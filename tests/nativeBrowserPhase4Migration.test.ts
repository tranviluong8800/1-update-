import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const db = read('android/app/src/main/java/com/viluong/ai/business/NativeBusinessDatabase.java');
const entity = read('android/app/src/main/java/com/viluong/ai/business/NativeBrowserStateEntity.java');
const dao = read('android/app/src/main/java/com/viluong/ai/business/NativeBrowserStateDao.java');
const plugin = read('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java');
const manager = read('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java');
const router = read('android/app/src/main/java/com/viluong/ai/business/NativeBrowserCommandRouter.java');
const search = read('android/app/src/main/java/com/viluong/ai/business/NativeBrowserSearchEngine.java');
const bridge = read('src/utils/capacitorBridge.ts');
const mini = read('src/components/AssistantMiniBrowser.tsx');
const assistant = read('src/components/TabAssistant.tsx');
const main = read('android/app/src/main/java/com/viluong/ai/business/MainActivity.java');
const youtube = read('android/app/src/main/java/com/viluong/ai/business/NativeYouTubePlayerManager.java');
const publicLookup = read('src/services/publicWebLookup.ts');

assert.match(db, /version\s*=\s*3\s*,/);
assert.ok(db.includes('new Migration(2, 3)'));
assert.ok(db.includes('CREATE TABLE IF NOT EXISTS native_browser_state'));
assert.ok(db.includes('migrateLegacyPayloadTable(db, "native_browser_state"'));
assert.ok(db.includes('"native_browser_state"'));
assert.ok(entity.includes('tableName = "native_browser_state"'));
assert.ok(entity.includes('primaryKeys = {"uid", "stateKey"}'));
assert.ok(dao.includes('WHERE uid = :uid AND stateKey = :stateKey'));

for (const method of ['getBrowserState', 'saveBrowserState', 'deleteBrowserState']) assert.ok(plugin.includes(method));
assert.ok(plugin.includes('NativePayloadCipher.encryptForStore(payload, allowKeyInitialization)'));
assert.ok(bridge.includes('nativeGetBrowserState'));
assert.ok(bridge.includes('nativeSaveBrowserState'));
assert.ok(mini.includes("nativeSaveBrowserState('history'"));
assert.ok(mini.includes('nativeSyncBrowserBookmarks'));
assert.ok(mini.includes('nativeSyncBrowserCustomSources'));
assert.ok(plugin.includes('syncBrowserBookmarks'));
assert.ok(plugin.includes('syncBrowserCustomSources'));
assert.ok(bridge.includes('nativeSyncBrowserBookmarks'));
assert.ok(bridge.includes('nativeSyncBrowserCustomSources'));
assert.ok(plugin.includes('syncBrowserTabs'));
assert.ok(bridge.includes('nativeSyncBrowserTabs'));
assert.ok(mini.includes('nativeSyncBrowserTabs(activeTabId, persistedTabs)'));
assert.ok(mini.includes("nativeSaveBrowserState('settings'"));

// Native WebView text selection must not expose Android's external selection actions.
assert.ok(manager.includes('filterExternalTextActions'));
assert.ok(manager.includes('startActionMode(android.view.ActionMode.Callback callback)'));
assert.ok(manager.includes('startActionMode(android.view.ActionMode.Callback callback, int type)'));
assert.ok(manager.includes('menu.clear()'));
assert.ok(manager.includes("Android's external Search/Share/app actions"));
assert.ok(mini.includes("payload.event === 'text_long_press'"));
assert.ok(mini.includes('setSelectedWebText(selected)'));
assert.ok(mini.includes('Tìm kiếm Web'));
assert.ok(mini.includes('Tìm sản phẩm'));
assert.ok(mini.includes('Gửi Trợ lý AI'));

// Marketplace controls must be activated by a fresh search action, not a restored tab query.
assert.ok(mini.includes('const [productControlsIntent, setProductControlsIntent]'));
assert.ok(mini.includes('setProductControlsIntent(isProductSearchIntent(trimmed)'));
assert.ok(mini.includes('productControlsIntent.tabId === activeTab.id'));
assert.ok(mini.includes('productControlsIntent.query === activeTab.query'));
assert.ok(mini.includes('setProductControlsIntent(null)'));
assert.ok(mini.includes('dismissedProductControlsQuery !== activeTab.query'));

// Web tab should use the full device viewport and enlarge page text by 10% without scaling app chrome.
assert.ok(manager.includes('DEFAULT_BROWSER_INITIAL_SCALE_PERCENT = 100'));
assert.ok(manager.includes('DEFAULT_BROWSER_TEXT_ZOOM_PERCENT = 110'));
assert.ok(manager.includes('view.setInitialScale(DEFAULT_BROWSER_INITIAL_SCALE_PERCENT)'));
assert.ok(manager.includes('settings.setTextZoom(DEFAULT_BROWSER_TEXT_ZOOM_PERCENT)'));
assert.ok(manager.includes('settings.setUserAgentString(defaultUserAgent)'));
assert.ok(manager.includes('settings.setUseWideViewPort(!googleMobilePage)'));
assert.ok(manager.includes('settings.setLoadWithOverviewMode(!googleMobilePage)'));
assert.ok(manager.includes('persistBrowserVisit(activityRef.get(), url, currentTitle)'));
assert.ok(manager.includes('row.stateKey = "visits"'));
assert.ok(manager.includes('NativePayloadCipher.encryptForStore'));
assert.ok(search.includes('filterAndSort'));
assert.ok(plugin.includes('filterBrowserResults'));
assert.ok(bridge.includes('nativeFilterBrowserResults'));
assert.ok(mini.includes('nativeFilterBrowserResults(data.webResults, filters)'));
assert.ok(mini.includes('nativeFetchPublicWebUrl(endpoint, 12000)'));
assert.ok(publicLookup.includes('nativeFetchPublicWebUrl'));

assert.ok(plugin.includes('EmbeddedBrowserManager.recordBrowserDownload(getContext(), downloadId, rawUrl, safeName, mediaType)'));
assert.ok(manager.includes('recordBrowserDownload(android.content.Context context, long downloadId, String url, String fileName, String mimeType)'));
assert.ok(plugin.includes('getBrowserDownloadHistory'));
assert.ok(plugin.includes('DownloadManager.Query().setFilterById(id)'));
assert.ok(bridge.includes('nativeGetBrowserDownloadHistory'));

assert.ok(manager.includes('translateNativeShellPage(String requestedUrl'));
assert.ok(manager.includes('s.nodes.length<120'));
assert.ok(plugin.includes('translateEmbeddedBrowserPage'));
assert.ok(bridge.includes('nativeTranslateEmbeddedBrowserPage'));
assert.ok(mini.includes('nativeTranslateEmbeddedBrowserPage(expectedUrl)'));
assert.ok(!mini.includes('WEB_TRANSLATE_APPLY_SCRIPT'));
assert.ok(router.includes('public static JSONObject resolve('));
assert.ok(plugin.includes('resolveAssistantBrowserCommand'));
assert.ok(bridge.includes('nativeResolveAssistantBrowserCommand'));
assert.ok(assistant.includes('await resolveBrowserAction(text,'));

assert.ok(manager.includes('public void onTrimMemory(int level)'));
assert.ok(main.includes('EmbeddedBrowserManager.getInstance().onTrimMemory(level)'));
assert.ok(manager.includes('saveNativeShellTabStateInternal(nativeShellActiveTabId)'));
assert.ok(youtube.includes('https://www.youtube.com/iframe_api'));
assert.ok(youtube.includes('new YT.Player'));
const embedded = read('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java');
assert.ok(embedded.includes("func:'pauseVideo'"), 'Embedded browser must pause nested YouTube iframe playback.');
assert.ok(embedded.includes("host==='player.vimeo.com'"), 'Embedded browser must pause Vimeo iframe playback where supported.');
assert.ok(embedded.includes('pauseDoc(document)'), 'Embedded browser must pause top-page and accessible same-origin HTML5 media.');


const browserManager = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const fullscreenWindowMethod = browserManager.slice(
  browserManager.indexOf('public void setUnifiedMediaFullscreenWindowState'),
  browserManager.indexOf('private void exitCustomViewInternal')
);
assert.ok(fullscreenWindowMethod.includes('insetsController.hide(WindowInsetsCompat.Type.systemBars())'),
  'WebView fullscreen must still enter immersive mode and hide system bars.');
assert.ok(!fullscreenWindowMethod.includes('setVideoOrientationMode('),
  'YouTube WebView fullscreen must not force Activity orientation changes that can destroy the custom fullscreen surface.');
assert.ok(browserManager.includes('customViewCallback.onCustomViewHidden()')
  && browserManager.includes('emitEvent("fullscreen_exit"'),
  'The existing WebChromeClient custom-view exit callback must remain intact.');

const geckoEngine = read('android/app/src/main/java/com/viluong/ai/business/GeckoViewEngine.java');
const nativeShell = read('android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt');

// GeckoView is an explicit canary in Native Shell; it must never replace the
// existing WebView production path or initialize just because the app starts.
assert.ok(manager.includes('setNativeShellGeckoCanaryEnabled(boolean enabled)'));
assert.ok(manager.includes('new GeckoViewEngine(activity)'));
assert.ok(manager.includes('candidate.attachTo(host)'));
assert.ok(manager.includes('source.setVisibility(View.GONE)'));
assert.ok(manager.includes('WebView vẫn được giữ để dự phòng'));
assert.ok(nativeShell.includes('browser.setNativeShellGeckoCanaryEnabled(!geckoCanaryActive)'));
assert.ok(nativeShell.includes('if (geckoCanaryActive) "WebView" else "Gecko thử"'));
assert.ok(manager.includes('if (!nativeShellBrowserActive)') === false
  || manager.includes('nativeShellBrowserActive && gecko != null && gecko.isOpened()'),
  'Gecko routing must be scoped to the Native Shell canary, not the main WebView.');

assert.ok(manager.includes('browserMediaActive || browserMediaPlaying || browserMediaPlaybackPending'),
  'Do not switch engines while browser media is active or awaiting its playback state.');
assert.ok(manager.includes('if (!force && active.isMediaPlaying())'),
  'Do not tear down an actively playing Gecko session during a normal engine switch.');
assert.ok(manager.includes('public boolean canSwitchNativeShellTab()'));
assert.ok(nativeShell.includes('browser.canSwitchNativeShellTab()'),
  'The Native Shell tab UI must not discard an active Gecko media session.');
assert.ok(manager.includes('fallback.reload()'),
  'The preserved WebView must refresh stale page content when Gecko is disabled.');
assert.ok(manager.includes('setNativeShellGeckoCanaryEnabledInternal(false, true'),
  'Explicit canary teardown and failure recovery must release Gecko resources.');
assert.ok(manager.includes('boolean preserveGeckoPlayback = retainedGecko != null')
  && manager.includes('retainedGecko.isOpened() && retainedGecko.isMediaPlaying()'),
  'Confirmed browser Back must preserve an actively playing Gecko background session.');
assert.ok(manager.includes('Could not retain Gecko background playback after browser Back'),
  'The retained Gecko surface must remain attached while background audio continues.');
assert.ok(manager.includes('if (preserveGeckoPlayback && retainedGecko != null)')
  && manager.includes('else {\n                    clearBrowserMediaSession();'),
  'Only a live Gecko playback session may bypass the normal browser media teardown.');

assert.ok(geckoEngine.includes('session.setNavigationDelegate(')
  && geckoEngine.includes('session.setProgressDelegate(')
  && geckoEngine.includes('session.setContentDelegate('),
  'Gecko canary must publish navigation, loading and title lifecycle state.');
assert.ok(geckoEngine.includes('public void evaluateJavaScript(String script, Consumer<String> callback)')
  && geckoEngine.includes('vlEvaluateJavaScript'),
  'Trusted Native Shell browser scripts must use the existing Gecko extension bridge.');
assert.ok(geckoEngine.includes('AiForegroundService.updateBrowserMediaSessionState(')
  && !geckoEngine.includes('new android.media.session.MediaSession('),
  'Gecko media must reuse the single existing Android media-session owner.');
assert.ok(manager.includes('if (nativeShellBrowserActive && gecko != null && gecko.isOpened())'),
  'The default embedded WebView must not accidentally route commands into a hidden Gecko canary.');

console.log('Native browser phase-4 migration contract: 40+ assertions passed.');
