import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const mini = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const nativeBrowser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');

const start = assistant.indexOf('const runAssistantMediaRequest = async');
const end = assistant.indexOf('const speakAndGlow =', start);
assert.ok(start >= 0 && end > start, 'Assistant media request handler must exist.');
const flow = assistant.slice(start, end);
assert.ok(flow.includes("playOrSearchMedia(query, 'movie'"), 'Movie requests must use the shared in-app video search/playback pipeline.');
assert.ok(flow.includes("playOrSearchMedia(query, 'music'"), 'Music requests must use the shared in-app search/playback pipeline.');
assert.ok(flow.includes("onSetAssistantMediaSafeMode(false)"), 'A YouTube request must restore the browser surface.');
assert.ok(flow.includes('setShowMiniBrowser(false)'), 'Assistant media requests must not leave the mini browser covering the in-app player.');
assert.ok(flow.includes('onSetWebMediaPlayerVisible(true)'), 'Assistant media requests must expose the existing in-app playback surface.');
assert.ok(flow.includes('onSetWebMediaPlayerVisible(true)'), 'Movie requests must expose the existing video player surface.');
assert.ok(flow.includes("onNavigateTab('web')"), 'Music and video requests must navigate to the Web tab.');
assert.ok(!flow.includes('onSetAssistantMediaSafeMode(true)'), 'A media request must not trigger destructive diagnostic teardown.');
assert.ok(!flow.includes('nativeCloseEmbeddedBrowser'), 'Assistant media requests must not directly close the Native WebView.');

assert.ok(app.includes("visitedTabs.includes('web') && ("), 'TabWeb must stay mounted after it has been visited.');
assert.ok(app.includes("activeTab === 'web' && !assistantMediaSafeMode ? 'block' : 'hidden'"), 'Safe mode must hide, not unmount, TabWeb.');
assert.ok(web.includes('enabled: !assistantMediaSafeMode'), 'The video iframe engine must suspend independently from WebView ownership.');
assert.ok(engine.includes('if (!enabled) {') && engine.includes('stopEngine();'), 'Video iframe suspension must release the player without unmounting TabWeb.');
assert.ok(mini.includes('nativePauseEmbeddedBrowserMedia();'), 'Hiding the mini browser must pause embedded media.');
assert.ok(mini.includes('nativeCloseEmbeddedBrowser();'), 'Native WebView close remains only in real MiniBrowser teardown.');

const browserMediaBridgeStart = nativeBrowser.indexOf('public void onMediaState(String rawPayload)');
const browserMediaBridgeEnd = nativeBrowser.indexOf('\n        }\n    }', browserMediaBridgeStart);
const browserMediaBridge = nativeBrowser.slice(browserMediaBridgeStart, browserMediaBridgeEnd);
assert.ok(nativeBrowser.includes('private volatile boolean browserMediaPlaybackPending = false;'),
  'Browser media playback intent must be published independently of the main-thread metadata update.');
assert.ok(browserMediaBridge.indexOf('browserMediaPlaybackPending = true;') >= 0
  && browserMediaBridge.indexOf('browserMediaPlaybackPending = true;') < browserMediaBridge.indexOf('mainHandler.post(() ->'),
  'A WebView play callback must mark the media intent synchronously before Activity.onPause can inspect browser state.');
assert.ok(browserMediaBridge.indexOf('startForegroundService(') >= 0
  && browserMediaBridge.indexOf('startForegroundService(') < browserMediaBridge.indexOf('mainHandler.post(() ->'),
  'The WebView media foreground service must be requested before queuing UI-thread media state.');
assert.match(nativeBrowser, /shouldKeepBrowserMediaInBackground\(\)[\s\S]*?browserMediaPlaybackPending[\s\S]*?WebViewMediaKeepAliveService\.isActive\(\)/,
  'Activity.onPause must preserve Chromium when a just-started browser media callback is still pending.');
assert.ok(nativeBrowser.includes('BROWSER_MEDIA_PAUSE_CONFIRMATION_MS = 1800L')
  && browserMediaBridge.includes('mainHandler.postDelayed('),
  'A transient Android PAUSED callback must not clear the browser keep-alive intent immediately.');
assert.ok(nativeBrowser.includes('browserMediaSignalGeneration.incrementAndGet();')
  && nativeBrowser.includes('browserMediaPlaybackPending = false;'),
  'Navigation or explicit media clearing must invalidate a pending keep-alive intent.');
assert.ok(nativeBrowser.includes('public boolean isAppInForeground()')
  && nativeBrowser.includes('public boolean isBackgroundMediaEnabled()'),
  'The media monitor must be able to distinguish Android backgrounding from a user pause.');
assert.ok(nativeBrowser.includes('resumeBackgroundMedia(active,0)')
  && nativeBrowser.includes('var p=m.play();'),
  'An OS-induced media pause in the background must retry the same HTML media element.');
assert.ok(nativeBrowser.includes('lastMediaInteractionAt<1400')
  && nativeBrowser.includes('explicitPauseUntil=Date.now()+5000'),
  'Background recovery must respect a recent user interaction and explicit MediaSession pause.');
assert.ok(nativeBrowser.includes("browserMediaDocumentToken = java.util.UUID.randomUUID().toString();")
  && nativeBrowser.includes('if (browserMediaActive || browserMediaPlaybackPending)'),
  'A new top-level document must not inherit the previous page playback intent.');
console.log('Assistant media/WebView lifecycle ownership: 24 assertions passed.');
