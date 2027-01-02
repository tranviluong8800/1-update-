import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const shell = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViluongNativeShell.kt', 'utf8');

assert.ok(browser.includes('onClick={() => void handleGoBack()}'),
  'The Web bottom Back button must navigate the previous browser page.');
assert.ok(browser.includes('disabled={!useNativeWv && !activeTab.pageUrl && activeTab.navIndex <= 0}'),
  'The Web bottom Back button must remain enabled when the native WebView owns the page.');
assert.match(browser, /if \(useNativeWv\) \{[\s\S]*?nativeGoBackEmbeddedBrowser\(\)/,
  'Toolbar Back must query native WebView history even if React pageUrl is stale.');
assert.match(native, /setSystemGestureExclusionRects/,
  'The embedded WebView must reserve the true left system edge for browser navigation.');
assert.match(native, /deliberateHorizontalSwipe && leftSafeRail && dx > 0f && !browserFullscreenMode/,
  'A rightward swipe from the actual left edge must route to browser Back before the safe-area filter.');
assert.match(native, /if \(nativeShellBrowserActive\) \{[\s\S]*?goBackSyncState\(\);[\s\S]*?return;/,
  'A Native Shell edge swipe must navigate the shared WebView directly instead of relying on the hidden React event bus.');
assert.match(activity, /installBrowserBackRouting/,
  'MainActivity must install browser-history Back routing.');
assert.match(activity, /if \(browser\.goBackSyncState\(\)\) return;/,
  'Android system Back must navigate native WebView history before the React fallback.');
assert.match(activity, /vl-native-browser-system-back/,
  'If native history is empty, MainActivity must dispatch Back to the React browser stack and consume it.');
assert.match(shell, /BackHandler\(enabled = selectedTab != VlMainTab\.WEB\)/,
  'The root Native Shell BackHandler must not dismiss the overlay while Web is selected.');
const webStart = shell.indexOf('private fun NativeWebScreen()');
const webBackStart = shell.indexOf('BackHandler(enabled = true)', webStart);
const webBackEnd = shell.indexOf('\n    }', webBackStart);
assert.ok(webStart >= 0 && webBackStart > webStart && webBackEnd > webBackStart,
  'The Native Shell Web screen must own a dedicated BackHandler.');
const webBackBlock = shell.slice(webBackStart, webBackEnd);
assert.match(webBackBlock, /browser\.goBackSyncState\(\)/,
  'Native Shell Back must call the WebView history controller.');
assert.doesNotMatch(webBackBlock, /NativeShellOverlayHost\.hide|activity\?\.finish/,
  'No previous Web page must never close the Native Shell overlay or finish the app.');
assert.ok(shell.includes('Triple("←", "back", true)'),
  'The Native Shell browser Back control must stay tappable even while its canGoBack snapshot is updating.');

const homeStart = browser.indexOf('const handleGoHome = useCallback(() => {');
const homeEnd = browser.indexOf('\n  const openSpeedDialForm', homeStart);
assert.ok(homeStart >= 0 && homeEnd > homeStart,
  'The Web Home handler must remain a distinct navigation action.');
const homeHandler = browser.slice(homeStart, homeEnd);
assert.ok(homeHandler.includes("window.dispatchEvent(new Event('vl:pause-external-media'))")
  && homeHandler.includes('nativeCloseEmbeddedBrowser()')
  && homeHandler.includes("lastOpenedUrlKeyRef.current = ''"),
  'Returning Home must pause React-hosted media, close the native YouTube document and invalidate its stale open key.');
const nativeCloseStart = native.indexOf('public void close() {');
const nativeCloseEnd = native.indexOf('\n    public void onActivityPause()', nativeCloseStart);
assert.ok(nativeCloseStart >= 0 && nativeCloseEnd > nativeCloseStart,
  'Native browser close must have an explicit teardown implementation.');
const nativeClose = native.slice(nativeCloseStart, nativeCloseEnd);
assert.ok(nativeClose.includes('clearBrowserMediaSession()')
  && nativeClose.includes('pauseMediaInWebViewInternal()')
  && nativeClose.includes('webView.loadUrl("about:blank")'),
  'Native browser close must clear the keep-alive media session, pause the page and replace the YouTube document.');

console.log('Web browser Back button, Android edge gesture, Activity Back and Native Shell Back: passed.');
