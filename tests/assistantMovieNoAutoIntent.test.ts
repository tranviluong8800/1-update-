import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');

const triggerStart = assistant.indexOf('const triggerPlayMusic = async (');
const triggerEnd = assistant.indexOf('const speakAndGlow =', triggerStart);
assert.ok(triggerStart >= 0 && triggerEnd > triggerStart, 'Assistant media handoff helper must exist.');
const trigger = assistant.slice(triggerStart, triggerEnd);
assert.ok(trigger.includes("openSearchAutomatically: kind !== 'movie'"), 'Voice movie requests must not auto-launch an external app.');
assert.ok(trigger.includes("openFull: kind === 'movie'"), 'In-app movie playback must retain its full player presentation.');

const movieStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const movieEnd = assistant.indexOf("} else {", assistant.indexOf('movieInfo:', movieStart));
assert.ok(movieStart >= 0 && movieEnd > movieStart, 'Local Assistant movie result path must exist.');
const movieFlow = assistant.slice(movieStart, movieEnd);
assert.ok(movieFlow.includes('mediaOptions: outcome?.searchResult.externalOptions.map'), 'Movie fallback links must remain available as explicit user actions.');

const autoLaunchGuard = 'if (options?.openSearchAutomatically !== false && targetOpt)';
assert.ok(store.includes(autoLaunchGuard), 'External Intent launch must remain behind the explicit auto-open option.');
const fallbackStart = store.indexOf('// Honest fallback — NEVER fake "Đang phát" for search-only links!');
const fallbackEnd = store.indexOf('// --- Music Player Controls ---', fallbackStart);
assert.ok(fallbackStart >= 0 && fallbackEnd > fallbackStart, 'Search-only fallback block must exist.');
const fallback = store.slice(fallbackStart, fallbackEnd);
assert.ok(fallback.includes('options?.openSearchAutomatically === false'), 'Disabled auto-open must produce a truthful manual-link message.');
assert.ok(fallback.includes('bấm liên kết'), 'User must be told how to open the external result manually.');

const mediaOptionsUi = assistant.slice(assistant.indexOf('{msg.mediaOptions &&'), assistant.indexOf('{msg.movieInfo &&'));
assert.ok(mediaOptionsUi.includes('onClick={() => openDeepLink(opt.url, opt.url)}'), 'External media links must still open from an explicit user tap.');

console.log('Assistant movie no-auto-Intent regression: 8 assertions passed.');
