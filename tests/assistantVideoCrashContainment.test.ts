import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assistant = readFileSync('src/components/TabAssistant.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const web = readFileSync('src/components/TabWeb.tsx', 'utf8');
const engine = readFileSync('src/components/useVideoPlayerEngine.ts', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');

const localStart = assistant.indexOf("if (localIntent?.kind === 'play_movie' || localIntent?.kind === 'search_media')");
const localEnd = assistant.indexOf("if (localIntent?.kind === 'stop_music')", localStart);
assert.ok(localStart >= 0 && localEnd > localStart, 'Direct movie/music intent branch must exist.');
const localFlow = assistant.slice(localStart, localEnd);
assert.ok(localFlow.includes('await runAssistantMediaRequest('), 'Direct movie and video search must use the shared guarded handler.');
assert.ok(!localFlow.includes('openMovieInApp('), 'Direct media commands must not route through the old browser-only path.');

const musicStart = assistant.indexOf("if (localIntent?.kind === 'play_music') {");
const musicEnd = assistant.indexOf('// Multi-platform product / website search', musicStart);
assert.ok(musicStart >= 0 && musicEnd > musicStart, 'Standalone play_music intent must exist.');
const standaloneMusicFlow = assistant.slice(musicStart, musicEnd);
assert.ok(standaloneMusicFlow.includes('await runAssistantMediaRequest(')
  && standaloneMusicFlow.includes('localIntent.songTitle')
  && standaloneMusicFlow.includes('localIntent.openInYouTubeApp'),
  'Standalone music commands must use the shared handler and forward explicit YouTube-app intent.');

const aiStart = assistant.indexOf("if (action.type === 'play_music' || action.type === 'play_movie' ||");
const aiEnd = assistant.indexOf("} else if (action.type === 'shopping') {", aiStart);
assert.ok(aiStart >= 0 && aiEnd > aiStart, 'AI media action branch must exist.');
assert.ok(assistant.slice(aiStart, aiEnd).includes("runAssistantMediaRequest(mediaKind, title, artist, 'ai-action', explicitYouTubeAppRequest)"), 'AI media actions must use the shared handler and forward explicit YouTube-app intent.');

const handlerStart = assistant.indexOf('const runAssistantMediaRequest = async');
const handlerEnd = assistant.indexOf('const speakAndGlow =', handlerStart);
const handler = assistant.slice(handlerStart, handlerEnd);
assert.ok(handler.includes('try {') && handler.includes('} catch (error)') && handler.includes('} finally {'), 'The full media request must be guarded.');
assert.ok(handler.includes('[VL-MEDIA-REQUEST-START]') && handler.includes('[VL-MEDIA-REQUEST-ERROR]') && handler.includes('[VL-MEDIA-REQUEST-RESULT]'), 'Media lifecycle diagnostics must record start, error and outcome.');
assert.ok(handler.includes("playOrSearchMedia(query, 'movie'"), 'Movie requests must use the shared verified video search/playback pipeline.');
assert.ok(handler.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !handler.includes("onNavigateTab('web'")
  && !handler.includes('onSetWebMediaPlayerVisible(true)')
  && handler.includes('target: \'standalone-oneplay-inline\', fullscreen: false'), 'Movie requests must expose independent inline OnePlay without Web navigation or automatic fullscreen.');
assert.ok(!handler.includes('youtube.com/results?search_query='), 'Movie requests must not stop at a YouTube search page.');
assert.ok(handler.includes("onOpenDedicatedMediaPlayer('music')")
  && handler.includes("onOpenDedicatedMediaPlayer('oneplay')")
  && !handler.includes("onNavigateTab('web'"),
  'Assistant music and movie commands use separate app-level player routes.');
assert.ok(!handler.includes('onSetAssistantMediaSafeMode(true)'), 'The request must not tear down the player/WebView tree.');

assert.ok(app.includes("(visitedTabs.includes('web') || dedicatedPlayerRoute === 'oneplay') && (")
  && app.includes("dedicatedPlayerRoute === 'oneplay' ? false : bottomNavAutoHidden")
  && app.includes("absolute inset-0 z-20 block overflow-y-auto"),
  'OnePlay engine host must be mounted independently of Web-tab visitation.');
assert.ok(app.includes('assistantMediaSafeMode={assistantMediaSafeMode}'), 'TabWeb must receive explicit suspension state.');
assert.ok(web.includes('enabled: !assistantMediaSafeMode'), 'The YouTube iframe engine must suspend separately.');
assert.ok(engine.includes('if (!enabled) {') && engine.includes('stopEngine();'), 'The iframe engine must release safely while disabled.');

const nativeStart = bridge.slice(bridge.indexOf('export async function nativeStartMusicPlayback('), bridge.indexOf('export async function nativeControlMusicPlayback('));
assert.ok(nativeStart.includes('ViLuongBridge.startNativeMusicPlayback('), 'Native music must start through its service entry point.');
assert.ok(!nativeStart.includes("controlNativeMusicPlayback({ action: 'stop' })"), 'Native start must not race an unnecessary foreground-service STOP before START.');
console.log('Assistant media crash-containment regression: 21 assertions passed.');
