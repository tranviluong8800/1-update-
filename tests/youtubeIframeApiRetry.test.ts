import assert from 'node:assert/strict';
import { test } from 'bun:test';
import { createYouTubeIframeApiLoader } from '../src/utils/youtubeIframeApiLoader';
import type {
  YouTubeIframeApiDocument,
  YouTubeIframeApiScript,
  YouTubeIframeApiWindow,
} from '../src/utils/youtubeIframeApiLoader';

type FakeApi = { Player?: unknown };
type FakeScript = YouTubeIframeApiScript & { removed: boolean; parentNode: object | null };

function makeEnvironment() {
  const scripts: FakeScript[] = [];
  const windowLike: YouTubeIframeApiWindow<FakeApi> = {};
  const documentLike: YouTubeIframeApiDocument = {
    querySelector: () => scripts.find((script) => !script.removed) ?? null,
    createElement: () => ({
      src: '',
      async: false,
      onerror: null,
      removed: false,
      parentNode: null,
      remove() {
        this.removed = true;
        this.parentNode = null;
      },
    } as FakeScript),
    head: {
      appendChild(script) {
        const fake = script as FakeScript;
        fake.parentNode = {};
        scripts.push(fake);
      },
    },
  };
  return { windowLike, documentLike, scripts };
}

test('YouTube IFrame API timeout clears the cached attempt and permits retry', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(10);

  const firstAttempt = load(env.windowLike, env.documentLike);
  assert.equal(await firstAttempt, null);
  assert.equal(env.scripts[0]?.removed, true, 'Timed-out script must be removed');

  const retry = load(env.windowLike, env.documentLike);
  assert.notEqual(retry, firstAttempt, 'Retry must not reuse the resolved-null Promise');
  assert.equal(env.scripts.length, 2, 'Retry must append a fresh API script');

  const api: FakeApi = { Player: class FakePlayer {} };
  env.windowLike.YT = api;
  env.windowLike.onYouTubeIframeAPIReady?.();
  assert.equal(await retry, api);
  assert.equal(await load(env.windowLike, env.documentLike), api);
});

test('YouTube IFrame API network error clears the cached attempt and permits retry', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(1000);

  const firstAttempt = load(env.windowLike, env.documentLike);
  env.scripts[0]?.onerror?.(new Event('error'));
  assert.equal(await firstAttempt, null);
  assert.equal(env.scripts[0]?.removed, true);

  const retry = load(env.windowLike, env.documentLike);
  assert.notEqual(retry, firstAttempt);
  assert.equal(env.scripts.length, 2);

  const api: FakeApi = { Player: class FakePlayer {} };
  env.windowLike.YT = api;
  env.windowLike.onYouTubeIframeAPIReady?.();
  assert.equal(await retry, api);
});

test('concurrent YouTube API requests share one in-flight script and previous callback', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(1000);
  let previousReadyCalls = 0;
  env.windowLike.onYouTubeIframeAPIReady = () => { previousReadyCalls += 1; };

  const first = load(env.windowLike, env.documentLike);
  const concurrent = load(env.windowLike, env.documentLike);
  assert.equal(first, concurrent);
  assert.equal(env.scripts.length, 1);

  const api: FakeApi = { Player: class FakePlayer {} };
  env.windowLike.YT = api;
  env.windowLike.onYouTubeIframeAPIReady?.();
  assert.equal(await first, api);
  assert.equal(previousReadyCalls, 1);
});

console.log('YouTube IFrame API retry and single-flight coverage: 3 runtime tests.');
