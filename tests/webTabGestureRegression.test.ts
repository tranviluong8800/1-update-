import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractBrowserSearchQueryFromUrl, isProductSearchIntent } from '../src/utils/browserActionEngine';
const app = readFileSync('src/App.tsx', 'utf8');
const browser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const miniBrowser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const audioManager = readFileSync('src/services/audioTaskManager.ts', 'utf8');
const audioCoordinator = readFileSync('android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java', 'utf8');
const bridgePlugin = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const capacitorBridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
assert.match(app, /const hideBottomNav = \(\) => \{\s*clearBottomNavIdleTimer\(\);\s*setBottomNavAutoHidden\(true\);\s*\}/,
  'An upward gesture must be able to hide the seven-tab bar on every tab, including Web.');
assert.match(app, /const showBottomNav = \(\) => \{\s*clearBottomNavIdleTimer\(\);\s*setBottomNavAutoHidden\(false\);\s*\}/,
  'A downward gesture must reveal the seven-tab bar and keep it visible until the next upward gesture.');
assert.match(app, /if \(activeTabRef\.current === 'web'\) return;/,
  'The timed reveal used on other tabs must not auto-hide the bar while browsing Web.');
assert.match(app, /vl-native-web-tab-swipe/, 'React must receive native WebView horizontal swipe events.');
assert.match(app, /handleSelectTab\(tabs\[nextIndex\]\.id\)/, 'Native swipes must use the existing seven-tab router.');
assert.match(browser, /Math\.abs\(dx\) >= 96f \* density\s*&& Math\.abs\(dx\) > Math\.abs\(dy\) \* 1\.6f/, 'Native browser tab swipes must require a deliberate 96dp horizontal gesture.');
assert.match(browser, /final float edgeZone = 76f \* density/, 'The left safe rail remains reserved for browser Back.');
assert.match(browser, /final boolean withinSafeGestureArea = tabSwipeStartX >= edgeGuard\s*&& tabSwipeStartX <= width - edgeGuard/,
  'Native WebView tab swipes must work across the content width outside Android system edges.');
assert.match(browser, /Math\.round\(40f \* getResources\(\)\.getDisplayMetrics\(\)\.density\)/,
  'Native WebView must reserve enough of the true left edge for Android to deliver browser Back.');
assert.match(browser, /deliberateHorizontalSwipe && leftSafeRail && dx > 0f && !browserFullscreenMode/,
  'A rightward swipe from the true left edge must route to browser history before the safe-area check.');
assert.match(browser, /else if \(deliberateHorizontalSwipe && withinSafeGestureArea && !browserFullscreenMode\)/,
  'Only horizontal swipes outside the reserved Back rail may switch app tabs.');
assert.match(browser, /dispatchBrowserEdgeBack\(\)/, 'Native browser must send safe-edge Back gestures to React.');
assert.match(browser, /dispatchAppTabSwipe\(dx\)/, 'Native WebView must forward horizontal swipes to the existing app-tab router.');
assert.match(browser, /dispatchBrowserVerticalSwipe\(dy < 0f \? "up" : "down"\)/,
  'Native WebView must forward upward and downward touch gestures to control the seven-tab bar.');
assert.match(miniBrowser, /payload\.event === 'browser_vertical_swipe'[\s\S]*?onContentSwipeRef\.current\?\.\(payload\.direction\)/,
  'The native WebView vertical direction must be delivered to the app navigation controller.');
assert.match(miniBrowser, /payload\.event === 'tab_swipe'[\s\S]*?vl-native-web-tab-swipe/,
  'The native WebView horizontal direction must continue to reach the app-tab router.');
assert.match(app, /TAB_SWIPE_THRESHOLD_PX = 64/, 'React tab paging must use the more responsive 64px swipe threshold.');
assert.match(app, /const inSafeGestureArea = touch\.clientX >= SYSTEM_EDGE_GUARD_PX\s*&& touch\.clientX <= viewportWidth - SYSTEM_EDGE_GUARD_PX/,
  'React tab paging must work across the content area while preserving Android outer system gesture edges.');
assert.doesNotMatch(app, /TAB_SWIPE_EDGE_ZONE_PX|!inLeftSafeRail && !inRightSafeRail/,
  'App tab paging must not be restricted to two narrow edge rails.');
assert.match(app, /activeTabRef\.current === 'web' && webBrowserFullScreen/, 'The app-level pager must be disabled in Web fullscreen.');
assert.match(bridgePlugin, /setEmbeddedBrowserFullscreen/, 'Native bridge must accept Web fullscreen gesture ownership.');
assert.match(capacitorBridge, /nativeSetEmbeddedBrowserFullscreen/, 'React must synchronize Web fullscreen state to native.');
assert.match(miniBrowser, /payload\.event === 'browser_edge_back'/, 'Native left-edge Back must reach the browser controller.');
assert.match(miniBrowser, /nativeSetEmbeddedBrowserFullscreen\(browserFullScreen\)/, 'Browser fullscreen state must disable native tab paging.');
assert.match(browser, /window\.__vlCanSwitchTab\(/, 'The webpage must decide whether it retains horizontal swipes.');
assert.match(browser, /window\.__vlCanSwitchTab=function\(dx,x,y\)[\s\S]*?document\.elementFromPoint\(x,y\)/,
  'Native swipe routing must hit-test viewport-relative WebView coordinates, even after the webpage has scrolled.');
assert.doesNotMatch(browser, /elementFromPoint\(x,y\+window\.scrollY\)/,
  'Do not add document scroll offset to elementFromPoint viewport coordinates; this can reject valid tab swipes on scrolled pages.');
assert.match(browser, /canvas,iframe,svg,\[draggable=true\].*?\[class\*=captcha i\]/,
  'Canvas, iframe, draggable and CAPTCHA surfaces must retain their full pointer/touch gesture without triggering app navigation.');
assert.match(browser, /catch\(e\)\{return false;\}\}\)\(\)";/,
  'Gesture ownership errors must fail closed so CAPTCHA drags cannot fall through to native tab navigation.');
assert.match(browser, /window\.__vlCanSwitchTab\(" \+ dx \+ "," \+ \(tabSwipeStartX \/ density\) \+ "," \+ \(tabSwipeStartY \/ density\) \+ "\) : false/,
  'If the page-side gesture ownership check is unavailable, native fallback must fail closed instead of hijacking a page drag.');

assert.match(browser, /st\.overflowX==='auto'\|\|st\.overflowX==='scroll'/, 'Horizontal scroll containers must retain available swipes.');
assert.match(browser, /dx<0&&n\.scrollLeft<max-3/, 'A carousel that can still scroll left must retain the swipe.');
assert.match(browser, /dx>0&&n\.scrollLeft>3/, 'A carousel that can still scroll right must retain the swipe.');

assert.match(miniBrowser, /aria-label="Xóa nội dung tìm kiếm"/, 'Address bar must expose a clear-text X control.');
assert.match(miniBrowser, /inputValue: ''/, 'Clear control must empty the input without closing the page.');
assert.ok(miniBrowser.includes('type="submit" aria-label="Tìm kiếm"'), 'Address bar must provide an explicit search submit control.');
assert.match(miniBrowser, /<Search className="h-4 w-4" \/>/, 'Search submit control must show a magnifier icon.');
assert.doesNotMatch(miniBrowser, /rounded-lg px-1\.5 py-1 text-\[10px\].*Kết quả/, 'Old Kết quả shortcut must be removed.');
assert.match(miniBrowser, /Tìm kiếm bằng giọng nói/, 'Web address bar must expose a dedicated voice-search control.');
assert.match(miniBrowser, /audioTaskManager\.tryAcquireSpeechSession\('web-search'\)/, 'Web voice search must acquire the shared speech-session lock.');
assert.match(assistant, /audioTaskManager\.tryAcquireSpeechSession\('assistant'\)/, 'Assistant voice recognition must use the same exclusive speech-session lock.');
assert.match(audioManager, /speechSessionOwner: 'assistant' \| 'web-search' \| null/, 'Audio manager must track the exclusive speech-session owner.');
assert.match(miniBrowser, /Native AudioCoordinator is the single microphone arbiter/, 'Web voice search must defer mic arbitration to the native single-owner coordinator.');
assert.match(audioCoordinator, /if \(isNotificationAudioBlockingMicrophone\(\)\)[\s\S]*?notificationTtsWaitRetries \+ 1/, 'Native Web voice recognition must wait for notification TTS and its echo cooldown before opening the mic.');
assert.match(audioCoordinator, /if \(nativeTtsSpeaking\) \{\s*stopCurrentUtteranceOnlyOnMain\(\);/, 'Native Web voice recognition must stop assistant TTS before capturing speech.');
assert.match(miniBrowser, /addressInputRef\.current\?\.blur\(\); setKeyboardInputFocused\(false\); runSearch\(activeTab\.inputValue, \{ source: 'web' \}\);/, 'Submitting an address-bar search must dismiss the keyboard and route to ordinary Web rather than inherit a previous custom-source filter.');
assert.match(miniBrowser, /!compactChrome && showProductSearchControls && !showHistory/, 'Marketplace category row must be hidden unless a product-search intent is detected.');
assert.match(miniBrowser, /!compactChrome && showProductSearchControls && \(/, 'Price/sort filters must be hidden unless a product-search intent is detected.');
assert.match(miniBrowser, /setDismissedProductControlsQuery\(activeTab\.query\)/, 'Users must be able to dismiss marketplace controls for the current query.');
assert.equal(isProductSearchIntent('giày dép'), true, 'A direct shoe/product query must show marketplace controls.');
assert.equal(isProductSearchIntent('gợi ý nơi bán giày dép'), true, 'Assistant seller suggestions must show marketplace controls.');
assert.equal(isProductSearchIntent('máy ép đế giày'), true, 'Shoe-factory machinery queries must show marketplace controls.');
assert.equal(isProductSearchIntent('tin tức ngành giày dép'), false, 'News about the footwear industry must not show shopping controls.');
assert.equal(isProductSearchIntent('hướng dẫn làm túi xách'), false, 'Tutorial queries must not show shopping controls.');
assert.equal(isProductSearchIntent('YouTube'), false, 'General website/video searches must not show shopping controls.');
assert.equal(
  extractBrowserSearchQueryFromUrl('https://www.google.com/search?q=site%3Azalo.me+YouTube'),
  'site:zalo.me YouTube',
  'A Google query typed inside the native WebView must update the active browser query.'
);
assert.equal(
  extractBrowserSearchQueryFromUrl('https://www.youtube.com/results?search_query=gi%C3%A0y+d%C3%A9p'),
  'giày dép',
  'A YouTube results page must expose its latest search term.'
);
assert.equal(
  extractBrowserSearchQueryFromUrl('https://www.youtube.com/watch?v=abcdefghijk'),
  null,
  'Opening a video result must not replace the prior search query with an empty value.'
);
assert.match(miniBrowser, /extractBrowserSearchQueryFromUrl\(payload\.url\)/, 'Native page navigation must refresh the query used for product-control visibility.');

assert.match(activity, /installBrowserBackRouting/, 'MainActivity must install AndroidX Back routing.');
assert.match(activity, /if \(browser\.isBrowserSurfaceVisible\(\)\)[\s\S]*?if \(browser\.goBackSyncState\(\)\) return;/,
  'System Back on a visible embedded page must navigate native WebView history first.');
assert.match(activity, /vl-native-browser-system-back/,
  'If native history is empty, Activity must dispatch a consumed Back request to React browser history.');
assert.doesNotMatch(activity, /new AlertDialog\.Builder/,
  'System Back must not ask to close the browser before checking its history.');
assert.match(browser, /isBrowserSurfaceVisible\(\)/, 'Native browser visibility must gate native history Back.');
assert.match(browser, /goBackSyncState\(\)/, 'The native browser manager must provide a shared WebView Back operation.');
assert.match(miniBrowser, /vl-native-web-close-request/, 'Legacy explicit browser-close requests must remain safely handled.');
assert.match(miniBrowser, /onClose\(\);/, 'The explicit close event may still dismiss the React browser surface.');
assert.doesNotMatch(miniBrowser, /pageUrl: null, videoId: null/, 'Browser navigation state must remain preserved.');
assert.match(browser, /return can;/, 'Native Back must report whether the WebView actually moved so React can fall back safely.');
assert.match(miniBrowser, /A Back gesture on the Web tab never closes the app or browser surface/,
  'Empty browser history must not be converted into an app-close action.');
assert.doesNotMatch(miniBrowser, /Không còn trang trước\. Vuốt cạnh trái lần nữa để thoát trình duyệt/,
  'A second edge swipe must not close the browser or app.');
assert.match(manifest, /enableOnBackInvokedCallback="true"/, 'Android predictive Back callbacks must be enabled for the app Activity.');
assert.match(browser, /This method serves both the visible toolbar arrow and Android system Back/,
  'Native toolbar and Android system Back share the same WebView history route.');

console.log('Web tab Back routing and left-edge gesture regression contract passed.');
