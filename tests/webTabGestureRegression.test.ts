import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync('src/App.tsx', 'utf8');
const browser = readFileSync('android/app/src/main/java/com/viluong/ai/business/EmbeddedBrowserManager.java', 'utf8');
const activity = readFileSync('android/app/src/main/java/com/viluong/ai/business/MainActivity.java', 'utf8');
const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
const miniBrowser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const audioManager = readFileSync('src/services/audioTaskManager.ts', 'utf8');
const audioCoordinator = readFileSync('android/app/src/main/java/com/viluong/ai/business/AudioCoordinator.java', 'utf8');
assert.match(app, /if \(activeTabRef\.current === 'web'\) \{[\s\S]*?setBottomNavAutoHidden\(false\);[\s\S]*?return;/, 'Web tab must bypass bottom-navigation auto-hide.');
assert.match(app, /if \(activeTabRef\.current === 'web'\) return;/, 'Web tab must not schedule a timer that hides the seven-tab bar.');
assert.match(app, /vl-native-web-tab-swipe/, 'React must receive native WebView horizontal swipe events.');
assert.match(app, /handleSelectTab\(tabs\[nextIndex\]\.id\)/, 'Native swipes must use the existing seven-tab router.');
assert.match(browser, /Math\.abs\(dx\) >= 64f \* density && Math\.abs\(dx\) > Math\.abs\(dy\) \* 1\.25f/, 'Only deliberate horizontal swipes qualify for app navigation.');
assert.match(browser, /tabSwipeStartX > edgeGuard && tabSwipeStartX < width - edgeGuard/, 'System gesture edges must remain excluded.');
assert.match(browser, /window\.__vlCanSwitchTab\(/, 'The webpage must decide whether it retains horizontal swipes.');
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
assert.match(miniBrowser, /addressInputRef\.current\?\.blur\(\); setKeyboardInputFocused\(false\); runSearch\(activeTab\.inputValue\);/, 'Submitting a search must dismiss the keyboard before navigating.');

assert.match(activity, /installBrowserBackConfirmation/, 'MainActivity must install AndroidX Back dispatcher handling.');
assert.match(activity, /new AlertDialog\.Builder\(MainActivity\.this\)/, 'System Back on Web must ask before closing.');
assert.match(activity, /setPositiveButton\("Đóng trình duyệt"/, 'Confirmation must expose close-browser action.');
assert.match(activity, /setNegativeButton\("Ở lại"/, 'Confirmation must allow staying on the page.');
assert.match(browser, /isBrowserSurfaceVisible\(\)/, 'Confirmation must only appear while browser is visible.');
assert.match(browser, /hideForSystemBack\(\)/, 'Confirmed Back must hide browser without destroying it.');
assert.match(activity, /vl-native-web-close-request/, 'MainActivity must notify the React Web tab after confirmation.');
assert.match(miniBrowser, /vl-native-web-close-request/, 'React Web tab must handle native close event.');
assert.match(miniBrowser, /pageUrl: null, videoId: null/, 'Close must return to Web content without clearing tab history.');
assert.doesNotMatch(activity, /goBackSyncState\(\)\) \{\s*return;/, 'System Back must not navigate browser history instead of asking to close.');


assert.match(manifest, /enableOnBackInvokedCallback="true"/, 'Android predictive Back callbacks must be enabled for the app Activity.');
assert.match(browser, /System edge-Back is handled separately by MainActivity/, 'Toolbar navigation must be distinct from system edge-Back close confirmation.');
assert.match(browser, /return can;/, 'Native toolbar Back must report actual page navigation so React history can be used as fallback.');

console.log('Web tab browser Back confirmation regression contract: 35 assertions passed.');
