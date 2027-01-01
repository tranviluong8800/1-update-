import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

const nativeBrowser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const browserBridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');

assert.ok(
  browser.includes('const pixelRatio = Math.max(')
    && browser.includes('pixelRatio });')
    && browser.includes('visible: true, pixelRatio'),
  'The native browser viewport must receive the CSS-to-physical pixel ratio on every visible bounds update.',
);
assert.ok(
  nativeBrowser.includes('appWebView.getLocationOnScreen(webLocation)')
    && nativeBrowser.includes('parent.getLocationOnScreen(parentLocation)')
    && nativeBrowser.includes('(float) x * scale')
    && nativeBrowser.includes('(float) y * scale')
    && nativeBrowser.includes('availableWidth - boundX')
    && nativeBrowser.includes('availableHeight - boundY'),
  'The sibling WebView must be translated from the Capacitor WebView screen origin and clipped to android.R.id.content.',
);
assert.ok(
  browserBridge.includes('pixelRatio?: number'),
  'The native browser bridge must carry the actual display/visual-viewport scale.',
);

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const mediaPlayer = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');

assert.ok(
  browser.includes('className="flex flex-col flex-1 min-h-0 overflow-y-auto relative bg-white/35 dark:bg-slate-950/35"'),
  'The browser content viewport must be a flex column so the native WebView slot expands to the available page height.',
);
const mediaRequestStart = assistant.indexOf('const runAssistantMediaRequest = async');
const mediaRequestEnd = assistant.indexOf('const speakAndGlow =', mediaRequestStart);
const mediaRequest = assistant.slice(mediaRequestStart, mediaRequestEnd);
const musicRequestStart = mediaRequest.indexOf("if (kind === 'music') {");
const movieRequestStart = mediaRequest.indexOf('// Movie requests open the app-owned OnePlay route', musicRequestStart);
const musicRequest = mediaRequest.slice(musicRequestStart, movieRequestStart);
assert.ok(
  mediaRequestStart >= 0 && musicRequestStart >= 0 && movieRequestStart > musicRequestStart
    && musicRequest.includes("await playOrSearchMedia(query, 'music', {")
    && musicRequest.includes('openSearchAutomatically: false')
    && musicRequest.includes('openFull: true')
    && musicRequest.includes("onOpenDedicatedMediaPlayer('music')")
    && !musicRequest.includes("onNavigateTab('web'"),
  'Voice song requests must use the dedicated Music player without navigating to the Web tab.',
);
assert.ok(
  mediaPlayer.includes('autoplay: 1') && mediaPlayer.includes('e.target.playVideo()'),
  'YouTube music tracks must use the existing visible player autoplay path.',
);

assert.ok(
  browser.includes('className="flex flex-col flex-1 min-h-0"'),
  'Fullscreen browser page host must consume only the remaining flex height after browser chrome.',
);
assert.ok(
  browser.includes('className="flex-1 min-h-0 w-full bg-white flex items-center justify-center"'),
  'Native WebView viewport must not use h-full, which can extend beneath the address bar and cover controls.',
);
assert.ok(
  browser.includes('expanded, browserFullScreen, addressBarCollapsed, menuOpen, showHistory, readerMode, useNativeWv'),
  'Native WebView bounds must be recalculated after fullscreen and browser chrome visibility changes.',
);
assert.ok(
  browser.includes('nativeSetEmbeddedBrowserBounds({ x, y, width, height, visible: true, pixelRatio })'),
  'The native WebView must continue receiving the measured content-only viewport bounds.',
);


assert.ok(
  app.includes("transform: webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay')")
    && app.includes("opacity: webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay') ? 0 : 1")
    && app.includes("visibility: webBrowserFullScreen || keyboardOffset > 100 ? 'hidden' : 'visible'")
    && app.includes("pointerEvents: webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay') ? 'none' : 'auto')"),
  'Fullscreen and keyboard hide the dock; swipe auto-hide uses transform/opacity so its exit animation is not cut off.',
);
assert.ok(
  app.includes("aria-hidden={webBrowserFullScreen || keyboardOffset > 100 || (bottomNavAutoHidden && dedicatedPlayerRoute !== 'oneplay') || undefined}"),
  'The 7-tab bar must be removed from accessibility interaction while browser fullscreen is active.',
);
assert.ok(
  browser.includes("payload.event === 'fullscreen_enter'") && browser.includes("setBrowserFullScreen(true)")
    && browser.includes("payload.event === 'fullscreen_exit'") && browser.includes("setBrowserFullScreen(false)"),
  'Native YouTube HTML5 fullscreen enter/exit events must drive the same app fullscreen state as the browser menu, hiding and restoring the 7-tab bar.',
);
assert.ok(
  browser.includes('window.visualViewport?.addEventListener(\'resize\', onViewportChange)')
    && browser.includes('window.visualViewport?.addEventListener(\'scroll\', onViewportChange)')
    && browser.includes('settledSyncTimer = window.setTimeout(() => syncRect(false), browserFullScreen ? 240 : 220)')
    && browser.includes("document.addEventListener('transitionend', onScrollOrResize, true)"),
  'Native WebView hit bounds must be remeasured after fullscreen/inset/viewport transitions settle.',
);


const audioTaskManager = readFileSync('src/services/audioTaskManager.ts', 'utf8');
const nativeAudioCoordinator = readFileSync('android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java', 'utf8');

assert.ok(
  browser.includes("new Event('vl:request-web-search-mic')")
    && assistant.includes("addEventListener('vl:request-web-search-mic'"),
  'Browser voice search must request an explicit Assistant microphone hand-off before opening recognition.',
);
assert.ok(
  browser.includes("tryAcquireSpeechSession('web-search')")
    && browser.includes('snapshot.isAssistantSpeaking')
    && browser.includes('snapshot.isNotificationSpeaking')
    && browser.includes('snapshot.isAlertTtsSpeaking'),
  'Web search must reserve the shared mic and wait for Assistant, Notification Reader and alert TTS output to finish.',
);
assert.ok(
  browser.includes('beginWebSearchListening()')
    && audioTaskManager.includes('beginWebSearchListening(): void')
    && audioTaskManager.includes("this.applyInterruptToMedia('duck')"),
  'Web voice search must duck rather than pause the active music player.',
);
assert.ok(
  audioTaskManager.includes('this.isListening ||')
    && audioTaskManager.includes('this.notificationQueue.shift()')
    && browser.includes('audioTaskManager.endListening()'),
  'Queued notification speech must remain queued during search capture and resume after the mic is released.',
);
assert.ok(
  browserBridge.includes('startNativeSpeechRecognition')
    && nativeAudioCoordinator.includes('systemRecognitionBridgePendingOrActive')
    && nativeAudioCoordinator.includes('commandMicBusy || micMode == MicMode.COMMAND_LISTENING'),
  'All speech recognition must continue using the single native AudioCoordinator rather than opening a parallel recorder.',
);
assert.ok(
  !browser.includes('audioTaskManager.beginListening(true)'),
  'Web voice search must not pause music or forcibly stop notification speech.',
);

console.log('Browser viewport, assistant music and voice-search microphone regression: all assertions passed.');
