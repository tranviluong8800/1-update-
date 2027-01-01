import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync('src/App.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const mini = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const videoSurface = readFileSync('src/components/VideoPlayerSurface.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');

// Visited tabs stay mounted for state preservation, but only the active tab is visible.
for (const tab of ['overview', 'orders', 'assistant', 'web']) {
  assert.ok(app.includes(`visitedTabs.includes('${tab}')`), `Visited ${tab} tab must be retained without requiring it to remain visible.`);
}
assert.match(app, /activeTab === 'web'[^\n]*'block' : 'hidden'/, 'Web tab wrapper must be hidden when any other tab is selected.');
assert.match(app, /activeTab === 'assistant'[^\n]*'block h-full min-h-0' : 'hidden'/, 'Assistant tab wrapper must hide map/search content when leaving Assistant.');
assert.match(app, /activeTab === 'orders' \? 'block' : 'hidden'/, 'Sales tab wrapper must not overlap Web or Assistant.');

// Video fullscreen and popup must relinquish their document/native window ownership on tab exit.
assert.match(web, /const hasCurrentVideoTrack = Boolean\(playerState\.video\.currentTrack\);[\s\S]*?if \(!isTabActive \|\| !hasCurrentVideoTrack\) \{\s*setUnifiedVideoFullscreen\(false\);/,
  'Leaving Web must synchronously request video fullscreen exit.');
assert.match(web, /if \(assistantMovieSessionActive \|\| isTabActive\) return;[\s\S]*?setVideoPopupOpen\(false\);[\s\S]*?setUnifiedVideoFullscreen\(false\);/,
  'Leaving Web after an Assistant movie session must remove the floating and fullscreen video layers.');
assert.match(web, /setMediaFullscreenOwner\('video-ui', videoUiOwnsFullscreen\)/,
  'Video fullscreen ownership must follow the popup/fullscreen visibility state.');
assert.match(videoSurface, /document\.documentElement\.classList\.toggle\('vl-video-fullscreen-active', fullscreen\)/,
  'Fullscreen CSS state must follow the active video surface.');
assert.match(videoSurface, /document\.body\.classList\.remove\('vl-video-fullscreen-active'\)/,
  'Unmount/cleanup must remove the document-level fullscreen class.');
assert.match(videoSurface, /if \(previousFullscreenRef\.current\) \{\s*enqueueNativeFullscreenTransition\(false\);/,
  'Exiting fullscreen must enqueue native immersive/orientation/brightness restoration.');
assert.match(videoSurface, /if \(fullscreenActiveRef\.current\) \{\s*enqueueNativeFullscreenTransition\(false\);/,
  'Unmounting a fullscreen video must enqueue native window-state restoration.');
assert.match(videoSurface, /nativeFullscreenOpsRef\.current = nativeFullscreenOpsRef\.current\.then\(/,
  'Native fullscreen transitions must be serialized to prevent stale enter/exit calls from racing.');

// Bounds refreshes for controls/orientation must not briefly hide the native
// surface; hiding belongs to the inactive branch or the actual component unmount.
const boundsCleanup = web.match(/return \(\) => \{\s*disposed = true;([\s\S]*?)\n    \};\n  \}, \[/)?.[1] || '';
assert.ok(boundsCleanup && !boundsCleanup.includes('hideSurface'),
  'A bounds observer refresh must not hide the native surface.');
assert.match(web, /useEffect\(\(\) => \(\) => \{\s*const generation = nextNativeVideoSurfaceLayoutGeneration\(\);\s*const hidden = \{[\s\S]*?void nativeSetVideoSurfaceBounds\(hidden\);[\s\S]*?void nativeSetYouTubeSurfaceBounds\(hidden\);/,
  'Both native video surfaces must be hidden with a newer generation when TabWeb actually unmounts.');

// Browser WebView must be hidden and paused while Web is inactive; scrolling must resync its bounds.
assert.match(mini, /open &&\s*isTabActive &&\s*useNativeWv/,
  'Native browser surface must only be visible when Web is active and browser is open.');
assert.match(mini, /if \(!open \|\| !isTabActive\)[\s\S]*?nativePauseEmbeddedBrowserMedia\(\);[\s\S]*?visible: false/,
  'Switching away from Web must pause and hide the native browser surface.');
assert.match(mini, /window\.addEventListener\('scroll', onScrollOrResize, true\)/,
  'Scrolling the page must resynchronize native browser surface bounds.');
assert.match(mini, /new ResizeObserver\(\(\) => syncRect\(false\)\)/,
  'Browser viewport size changes must resynchronize native browser bounds.');
assert.match(mini, /window\.removeEventListener\('scroll', onScrollOrResize, true\)/,
  'Browser scroll listeners must be removed on cleanup to avoid stale overlays.');

// Assistant map results are owned by the Assistant tab, not a separate global overlay.
assert.ok(assistant.includes("embedType: 'maps_search'"), 'Map search result must remain part of Assistant content.');
assert.ok(app.includes("activeTab === 'assistant' ? 'block h-full min-h-0' : 'hidden'"), 'Map content must disappear with the Assistant tab.');

console.log('Tab switching media/map/browser overlay lifecycle: 18 assertions passed.');
