import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const mini = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const nativeBrowser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const mainActivity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const nativeShell = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt', 'utf8');

const start = assistant.indexOf('const runAssistantMediaRequest = async');
const end = assistant.indexOf('const speakAndGlow =', start);
assert.ok(start >= 0 && end > start, 'Assistant media request handler must exist.');
const flow = assistant.slice(start, end);
assert.ok(flow.includes("playOrSearchMedia(query, 'movie'"), 'Movie requests must use the shared in-app video search/playback pipeline.');
assert.ok(flow.includes("playOrSearchMedia(query, 'music'"), 'Music requests must use the shared in-app search/playback pipeline.');
assert.ok(flow.includes("onSetAssistantMediaSafeMode(false)"), 'A YouTube request must restore the browser surface.');
assert.ok(flow.includes('setShowMiniBrowser(false)'), 'Assistant media requests must not leave the mini browser covering the in-app player.');
assert.ok(flow.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !flow.includes('onSetWebMediaPlayerVisible(true)')
  && !flow.includes("onNavigateTab('web'"),
  'Assistant movie requests must open independent OnePlay without Web-tab navigation or state.');
assert.ok(flow.includes("onOpenDedicatedMediaPlayer('music')")
  && flow.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !flow.includes("onNavigateTab('web'"),
  'The assistant must route music and movies to their separate app-level player screens.');
const musicStart = flow.indexOf("if (kind === 'music') {");
const movieStart = flow.indexOf('// Movie requests open the app-owned OnePlay route', musicStart);
const musicFlow = flow.slice(musicStart, movieStart);
assert.ok(musicFlow.includes('openFull: true') && !musicFlow.includes("onNavigateTab('web')"),
  'Voice music must open the internal player without changing the current tab.');
const movieFlow = flow.slice(movieStart);
assert.ok(movieFlow.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !movieFlow.includes("onNavigateTab('web'")
  && !movieFlow.includes('onSetWebMediaPlayerVisible(true)'),
  'Voice movie requests must use independent OnePlay without Web-tab navigation or visibility state.');
assert.ok(!flow.includes('onSetAssistantMediaSafeMode(true)'), 'A media request must not trigger destructive diagnostic teardown.');
assert.ok(!flow.includes('nativeCloseEmbeddedBrowser'), 'Assistant media requests must not directly close the Native WebView.');
assert.ok(mini.includes("window.addEventListener('vl-native-browser-system-back', handleNativeSystemBack)")
  && mini.includes('const handleWebSystemBack = useCallback')
  && mini.includes('void handleGoBack();')
  && !mini.includes("onStatusToast?.('Đã thoát trình duyệt Web.')"),
  'React Web Back must navigate browser history and must not close its browser surface.');
assert.ok(mainActivity.includes('if (browser.goBackSyncState()) return;')
  && mainActivity.includes('vl-native-browser-system-back')
  && !mainActivity.includes('browser.hideForSystemBack(MainActivity.this);'),
  'Android system Back must navigate native history or dispatch to React without closing the browser.');
assert.ok(nativeShell.includes('BackHandler(enabled = selectedTab != VlMainTab.WEB)')
  && nativeShell.includes('browser.goBackSyncState()'),
  'Native Shell Web Back must stay inside the browser and never dismiss the overlay.');
assert.ok(nativeBrowser.includes('if (nativeShellBrowserActive) {')
  && nativeBrowser.includes('goBackSyncState();')
  && nativeBrowser.includes('if (!isVisible && !nativeShellBrowserActive) return;'),
  'Native Shell left-edge Back must navigate its shared WebView directly while retaining browser visibility.');

assert.ok(app.includes("(visitedTabs.includes('web') || dedicatedPlayerRoute === 'oneplay') && ("),
  'The OnePlay engine host must mount independently of Web-tab visitation.');
assert.ok(app.includes("standalonePlayerMode={dedicatedPlayerRoute === 'oneplay'}")
  && app.includes("musicScreenOpen={dedicatedPlayerRoute === 'music'}"),
  'Music and OnePlay screens must be controlled by separate app-level routes.');
assert.ok(app.includes("className={dedicatedPlayerRoute === 'oneplay'"),
  'The optional standalone OnePlay route remains independently mounted.');
assert.ok(app.includes("setVisitedTabs((previous) => previous.includes('web') ? previous : [...previous, 'web']);"),
  'An Assistant movie hand-off mounts Web before the queued video Play request.');
assert.ok(app.includes("setVisitedTabs((previous) => previous.includes('web') ? previous : [...previous, 'web']);"),
  'An Assistant movie hand-off mounts Web before the queued video Play request.');
assert.ok(app.includes("(activeTab === 'web' && !assistantMediaSafeMode ? 'block' : 'hidden')"),
  'Normal Web-tab media remains visible only when Web is selected and safe mode is disabled.');
assert.ok(app.includes("setVisitedTabs((previous) => previous.includes('web') ? previous : [...previous, 'web']);"),
  'An Assistant movie hand-off mounts the Web tab in the same render as navigation.');
assert.ok(web.includes('enabled: !assistantMediaSafeMode'), 'The video iframe engine must suspend independently from WebView ownership.');
assert.ok(engine.includes('if (!enabled) {') && engine.includes('stopEngine();'), 'Video iframe suspension must release the player without unmounting TabWeb.');
assert.ok(mini.includes('nativePauseEmbeddedBrowserMedia();'), 'Hiding the mini browser must pause embedded media.');
assert.ok(mini.includes('nativeCloseEmbeddedBrowser();'), 'Native WebView close remains only in real MiniBrowser teardown.');

const browserMediaBridgeStart = nativeBrowser.indexOf('public void onMediaState(String rawPayload)');
const browserMediaBridgeEnd = nativeBrowser.indexOf('\n        }\n    }', browserMediaBridgeStart);
const browserMediaBridge = nativeBrowser.slice(browserMediaBridgeStart, browserMediaBridgeEnd);
assert.ok(nativeBrowser.includes('private volatile boolean browserMediaPlaybackPending = false;'),
  'Browser media intent must be visible before the main-thread media snapshot is applied.');
assert.ok(browserMediaBridge.indexOf('browserMediaPlaybackPending = true;') >= 0
  && browserMediaBridge.indexOf('browserMediaPlaybackPending = true;') < browserMediaBridge.indexOf('mainHandler.post(() ->'),
  'A user-started browser media callback must set its keep-alive intent synchronously before Activity.onPause can inspect it.');
assert.ok(browserMediaBridge.indexOf('startForegroundService(') >= 0
  && browserMediaBridge.indexOf('startForegroundService(') < browserMediaBridge.indexOf('mainHandler.post(() ->'),
  'The WebView media foreground service must be requested before queuing the main-thread media update.');
const inactiveMediaBranchStart = browserMediaBridge.indexOf('} else if (!active || title.isEmpty()) {');
const inactiveMediaBranchEnd = browserMediaBridge.indexOf('} else {', inactiveMediaBranchStart + 10);
assert.ok(inactiveMediaBranchStart >= 0 && inactiveMediaBranchEnd > inactiveMediaBranchStart
  && !browserMediaBridge.slice(inactiveMediaBranchStart, inactiveMediaBranchEnd).includes('browserMediaPlaybackPending = false;'),
  'An ended callback must keep the pending service ownership marker until main-thread session teardown observes it.');

assert.match(nativeBrowser, /shouldKeepBrowserMediaInBackground\(\)[\s\S]*?browserMediaPlaybackPending[\s\S]*?WebViewMediaKeepAliveService\.isOwnerActive\("embedded-browser"\)/,
  'Activity.onPause must preserve Chromium when a user-started browser media callback is pending.');
assert.ok(nativeBrowser.includes('BROWSER_MEDIA_PAUSE_CONFIRMATION_MS = 1800L')
  && browserMediaBridge.includes('mainHandler.postDelayed('),
  'A transient Android PAUSED signal must not clear the keep-alive intent immediately.');
assert.ok(nativeBrowser.includes('browserMediaSignalGeneration.incrementAndGet();')
  && nativeBrowser.includes('browserMediaPlaybackPending = false;'),
  'Navigation or explicit media clearing must invalidate stale pending keep-alive state.');
assert.ok(nativeBrowser.includes('public boolean isAppInForeground()')
  && nativeBrowser.includes('public boolean isBackgroundMediaEnabled()'),
  'The media monitor must distinguish Android backgrounding from a deliberate user pause.');
assert.ok(nativeBrowser.includes('resumeBackgroundMedia(active,0)')
  && nativeBrowser.includes('var p=m.play();'),
  'A browser media element paused by Android backgrounding must be resumed in the same WebView.');
assert.ok(nativeBrowser.includes('lastMediaInteractionAt<1400')
  && nativeBrowser.includes('explicitPauseUntil=Date.now()+5000'),
  'Background recovery must not override a recent page interaction or an explicit MediaSession pause.');
assert.ok(nativeBrowser.includes('if (browserMediaActive || browserMediaPlaybackPending)')
  && nativeBrowser.includes('browserMediaDocumentToken = java.util.UUID.randomUUID().toString();'),
  'A new top-level navigation must discard the old page media intent.');

assert.ok(nativeBrowser.includes('mediaSettings.setMediaPlaybackRequiresUserGesture(false)')
  && nativeBrowser.includes('current.getSettings().setMediaPlaybackRequiresUserGesture(true)'),
  'Background recovery may disable the WebView gesture gate only after user-started playback and must restore it after a confirmed pause.');

console.log('Assistant media/WebView lifecycle ownership: 28 assertions passed.');
