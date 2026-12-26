import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const native = readFileSync('android/app/src/main/java/com/viluong/ai/business/ViLuongBridgePlugin.java', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');

assert.ok(assistant.includes('nativeOpenYouTubeMedia,'), 'Assistant must use the guarded native YouTube Intent bridge.');
assert.ok(assistant.includes('const openMovieExternally = async'), 'Movie launch must be isolated in a dedicated helper.');
assert.ok(assistant.includes('await nativeOpenYouTubeMedia({ query, url: safeUrl })'), 'Movie request must automatically hand off to YouTube with a safe URL fallback.');
assert.ok(assistant.includes("reportMediaPlaybackError(error, 'TabAssistant.openMovieExternally')"), 'Unexpected native Intent bridge errors must be contained and diagnosed.');
assert.ok(bridge.includes('if (!isNativeAndroid() || !ViLuongBridge?.openYouTubeMedia)'), 'Non-native/plugin-missing devices must fail safely.');
assert.ok(bridge.includes('return { opened: false, pendingUnlock: false };'), 'Bridge exceptions must return a safe failure result.');
assert.ok(native.includes('ActivityNotFoundException opening YouTube package=com.google.android.youtube'), 'Native YouTube app launch must catch missing-app errors.');
assert.ok(native.includes('SecurityException opening YouTube package=com.google.android.youtube'), 'Native YouTube app launch must catch permission/security errors.');
assert.ok(native.includes('ActivityNotFoundException opening YouTube web video'), 'Native launcher must catch browser fallback errors.');
const nativeOpenMethodStart = native.indexOf('public void openYouTubeMedia(PluginCall call)');
const nativeOpenMethodEnd = native.indexOf('private boolean isRoleAssistantHeldInternal()', nativeOpenMethodStart);
const nativeOpenMethod = native.slice(nativeOpenMethodStart, nativeOpenMethodEnd);
assert.ok(nativeOpenMethod.includes('catch (Throwable error)'), 'Native bridge method must catch unexpected Intent failures.');
assert.ok(nativeOpenMethod.includes('ret.put("opened", false)'), 'Native bridge must resolve safely so the manual link remains usable.');

const movieStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const movieBranchStart = assistant.indexOf("if (mediaKind === 'movie')", movieStart);
const movieBranchEnd = assistant.indexOf('// Music keeps its existing in-app/native playback path.', movieBranchStart);
assert.ok(movieStart >= 0 && movieBranchStart > movieStart && movieBranchEnd > movieBranchStart, 'Voice movie branch must exist.');
const movieFlow = assistant.slice(movieBranchStart, movieBranchEnd);
assert.ok(movieFlow.includes("triggerPlayMusic(localIntent.query, '', 'movie', true)"), 'Movie lookup must remain search-only and never start the embedded iframe.');
assert.ok(movieFlow.includes('await openMovieExternally(localIntent.query, outcome.searchResult.externalOptions)'), 'Movie search result must be handed to native YouTube automatically.');
assert.ok(movieFlow.includes('mediaOptions: outcome.searchResult.externalOptions.map'), 'Manual result links must remain available if automatic launch fails.');
assert.ok(!movieFlow.includes("onNavigateTab('web')"), 'Movie voice request must not navigate to the Web tab.');
assert.ok(!movieFlow.includes('playVideoTrackList('), 'Movie voice request must never start the in-app video track.');

const aiStart = assistant.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||");
const aiEnd = assistant.indexOf("} else if (action.type === 'shopping')", aiStart);
assert.ok(aiStart >= 0 && aiEnd > aiStart, 'AI movie action path must exist.');
const aiMediaFlow = assistant.slice(aiStart, aiEnd);
const aiMovieStart = aiMediaFlow.indexOf("if (mediaKind === 'movie')");
const aiMovieEnd = aiMediaFlow.indexOf("} else {", aiMovieStart);
assert.ok(aiMovieStart >= 0 && aiMovieEnd > aiMovieStart, 'AI movie action must have its own external-launch branch.');
const aiMovieFlow = aiMediaFlow.slice(aiMovieStart, aiMovieEnd);
assert.ok(aiMovieFlow.includes('await openMovieExternally(title, outcome.searchResult.externalOptions)'), 'AI movie action must open YouTube automatically.');
assert.ok(aiMovieFlow.includes("onSetWebMediaPlayerVisible(false)"), 'AI movie action must keep embedded player hidden.');
assert.ok(!aiMovieFlow.includes("onNavigateTab('web'"), 'AI movie action must not navigate to the embedded Web player.');

const ttsLocalStart = movieFlow.indexOf('if (settings.assistantReadAloud)');
const ttsLocalEnd = movieFlow.indexOf('} catch (error)', ttsLocalStart);
const localTts = movieFlow.slice(ttsLocalStart, ttsLocalEnd);
assert.ok(localTts.includes('speakAndGlow(movieConfirmation, false)'), 'Voice movie TTS must read only the short launch confirmation.');
assert.ok(!localTts.includes('movieRes.ttsSummary'), 'Long movie description must not be sent to TTS.');

const rawReplyStart = assistant.indexOf('const rawReply =');
const rawReplyEnd = assistant.indexOf('const finalReply =', rawReplyStart);
const rawReply = assistant.slice(rawReplyStart, rawReplyEnd);
assert.ok(rawReply.includes("action.type === 'play_movie' || action.mediaKind === 'movie'"), 'AI movie action must bypass long model description.');
assert.ok(rawReply.includes(': musicSpokenReply'), 'AI movie reply must use only the short launch confirmation.');
assert.ok(assistant.includes('speakAndGlow(isMovieAction ? musicSpokenReply : botMsg.text'), 'AI movie TTS must speak the short confirmation, not the card description.');

const manualUiStart = assistant.indexOf('{msg.mediaOptions &&');
const manualUiEnd = assistant.indexOf('{msg.movieInfo &&');
const manualUi = assistant.slice(manualUiStart, manualUiEnd);
assert.ok(manualUi.includes("await openDeepLink(opt.url, opt.url)"), 'Manual media links must still open on explicit tap.');
assert.ok(manualUi.includes("reportMediaPlaybackError(error, 'TabAssistant.mediaLinkIntent')"), 'Manual Intent errors must be caught and diagnosed.');

const fallbackStart = store.indexOf('// Honest fallback — NEVER fake "Đang phát" for search-only links!');
const fallbackEnd = store.indexOf('// --- Music Player Controls ---', fallbackStart);
const fallback = store.slice(fallbackStart, fallbackEnd);
assert.ok(fallback.includes('bấm liên kết'), 'Search results must retain a manual link fallback.');

console.log('Assistant movie auto-Intent, safe fallback and short-TTS regression: 22 assertions passed.');
