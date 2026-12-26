import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');

const triggerStart = assistant.indexOf('const triggerPlayMusic = async (');
const triggerEnd = assistant.indexOf('const speakAndGlow =', triggerStart);
assert.ok(triggerStart >= 0 && triggerEnd > triggerStart, 'Assistant media handoff helper must exist.');
const trigger = assistant.slice(triggerStart, triggerEnd);
assert.ok(trigger.includes("openSearchAutomatically: kind !== 'movie'"), 'Voice movie requests must not auto-launch an external app.');
assert.ok(trigger.includes("openFull: kind === 'movie'"), 'Existing music/movie helper contract remains explicit.');

const movieStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const movieBranchStart = assistant.indexOf("if (mediaKind === 'movie')", movieStart);
const movieBranchEnd = assistant.indexOf('// Music keeps its existing in-app/native playback path.', movieBranchStart);
assert.ok(movieStart >= 0 && movieBranchStart > movieStart && movieBranchEnd > movieBranchStart, 'Assistant movie fallback branch must exist.');
const movieFlow = assistant.slice(movieBranchStart, movieBranchEnd);
assert.ok(movieFlow.includes("triggerPlayMusic(localIntent.query, '', 'movie', true)"), 'Voice movie requests must use search-only mode.');
assert.ok(movieFlow.includes('mediaOptions: outcome.searchResult.externalOptions.map'), 'Movie fallback links must remain available as explicit user actions.');
assert.ok(!movieFlow.includes("onNavigateTab('web')"), 'Voice movie request must not navigate into the legacy Web player.');
assert.ok(!movieFlow.includes('onSetWebMediaPlayerVisible(true)'), 'Voice movie request must not mount Web media UI.');
assert.ok(!movieFlow.includes('setShowMiniBrowser('), 'Voice movie request must not mount AssistantMiniBrowser.');
assert.ok(!movieFlow.includes('playVideoTrackList('), 'Voice movie request must not instantiate the in-app video track.');

const autoLaunchGuard = 'if (options?.openSearchAutomatically !== false && targetOpt)';
assert.ok(store.includes(autoLaunchGuard), 'External Intent launch must remain behind explicit auto-open option.');
const fallbackStart = store.indexOf('// Honest fallback — NEVER fake "Đang phát" for search-only links!');
const fallbackEnd = store.indexOf('// --- Music Player Controls ---', fallbackStart);
assert.ok(fallbackStart >= 0 && fallbackEnd > fallbackStart, 'Search-only fallback block must exist.');
const fallback = store.slice(fallbackStart, fallbackEnd);
assert.ok(fallback.includes('options?.openSearchAutomatically === false'), 'Disabled auto-open must produce a truthful manual-link message.');
assert.ok(fallback.includes('bấm liên kết'), 'User must be told how to open the external result manually.');

const mediaOptionsUi = assistant.slice(assistant.indexOf('{msg.mediaOptions &&'), assistant.indexOf('{msg.movieInfo &&'));
assert.ok(mediaOptionsUi.includes("await openDeepLink(opt.url, opt.url)"), 'External media links must open only after an explicit user tap.');
assert.ok(mediaOptionsUi.includes("reportMediaPlaybackError(error, 'TabAssistant.mediaLinkIntent')"), 'External Intent failures must be logged safely.');

console.log('Assistant movie no-auto-Intent and safe fallback regression: 12 assertions passed.');
