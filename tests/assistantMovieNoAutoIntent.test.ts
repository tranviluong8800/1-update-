import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const browser = readFileSync('src/components/AssistantMiniBrowser.tsx', 'utf8');
const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');

assert.ok(!assistant.includes('nativeOpenYouTubeMedia'), 'Assistant movie commands must not call native YouTube Intent.');
assert.ok(assistant.includes('const openMovieInApp = (query: string, url?: string)'), 'Assistant must route movie links into the in-app browser.');
assert.ok(assistant.includes("source: 'youtube' as const"), 'Fallback movie search must target YouTube inside the app.');
assert.ok(assistant.includes("type: 'open_url' as const"), 'Direct movie URLs must open inside the in-app browser.');
assert.ok(assistant.includes("triggerPlayMusic(localIntent.query, '', 'movie', false)"), 'Voice movie request must allow direct playable results.');
assert.ok(assistant.includes("triggerPlayMusic(title, artist, 'movie', false)"), 'Gemini movie action must allow direct playable results.');
assert.ok(assistant.includes("onSetWebMediaPlayerVisible(true)"), 'Direct video must reveal the in-app player surface.');
assert.ok(assistant.includes("onNavigateTab('web', { assistantMovieSession: true })"), 'Direct movie playback must enter the owned Web player session.');
assert.ok(store.includes('playVideoTrackList(result.playableItems, 0)'), 'Direct movie results must use the existing internal video player.');
assert.ok(browser.includes("case 'open_url':"), 'The internal browser must support opening selected movie URLs.');
assert.ok(browser.includes('openPageInternally(action.url, action.label)'), 'Movie URLs must stay inside the internal browser.');
assert.ok(web.includes('Mở trên YouTube'), 'External YouTube launch may remain as a separate explicit player control.');

const mediaOptionsStart = assistant.indexOf('{msg.mediaOptions &&');
const mediaOptionsEnd = assistant.indexOf('{msg.movieInfo &&');
const mediaOptions = assistant.slice(mediaOptionsStart, mediaOptionsEnd);
assert.ok(mediaOptions.includes('openMovieInApp('), 'Movie result buttons must route internally.');
assert.ok(!mediaOptions.includes('openDeepLink('), 'Movie result buttons must not launch external apps.');

const movieLinksStart = assistant.indexOf('{msg.movieInfo.links.length > 0');
const movieLinksEnd = assistant.indexOf('{msg.productResults', movieLinksStart);
const movieLinks = assistant.slice(movieLinksStart, movieLinksEnd);
assert.ok(movieLinks.includes('openMovieInApp('), 'Movie card YouTube/trailer links must open internally.');

const localStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const localEnd = assistant.indexOf('// Music keeps its existing in-app/native playback path.', localStart);
const localFlow = assistant.slice(localStart, localEnd);
assert.ok(localFlow.includes('openMovieInApp('), 'Voice fallback must open the in-app browser when no direct stream exists.');
assert.ok(localFlow.includes('speakAndGlow(movieConfirmation, false)'), 'Movie voice response remains short and does not read the long card.');

const aiStart = assistant.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||");
const aiEnd = assistant.indexOf("} else if (action.type === 'shopping')", aiStart);
const aiFlow = assistant.slice(aiStart, aiEnd);
assert.ok(aiFlow.includes('openMovieInApp('), 'Gemini movie fallback must open the in-app browser.');
assert.ok(aiFlow.includes('musicSpokenReply'), 'Gemini movie TTS uses the short confirmation.');

console.log('Assistant in-app movie routing regression: 20 assertions passed.');
