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

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

test('YouTube IFrame API timeout automatically retries with a fresh script', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(100, 2);

  const request = load(env.windowLike, env.documentLike);
  await sleep(160);
  assert.equal(env.scripts[0]?.removed, true, 'Timed-out script must be removed');
  assert.equal(env.scripts.length, 2, 'A fresh script must be appended for the bounded retry');

  const api: FakeApi = { Player: class FakePlayer {} };
  env.windowLike.YT = api;
  env.windowLike.onYouTubeIframeAPIReady?.();
  assert.equal(await request, api);
  assert.equal(await load(env.windowLike, env.documentLike), api);
});

test('YouTube IFrame API network error automatically retries with a fresh script', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(100, 2);

  const request = load(env.windowLike, env.documentLike);
  env.scripts[0]?.onerror?.(new Event('error'));
  await sleep(125);
  assert.equal(env.scripts[0]?.removed, true);
  assert.equal(env.scripts.length, 2);

  const api: FakeApi = { Player: class FakePlayer {} };
  env.windowLike.YT = api;
  env.windowLike.onYouTubeIframeAPIReady?.();
  assert.equal(await request, api);
});

test('concurrent YouTube API requests share one in-flight retry sequence', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(1000, 2);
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

test('exhausted YouTube API failures clear the single-flight cache for a future request', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(10, 1);
  const first = load(env.windowLike, env.documentLike);
  assert.equal(await first, null);
  assert.equal(env.scripts[0]?.removed, true);

  const retry = load(env.windowLike, env.documentLike);
  assert.notEqual(retry, first);
  assert.equal(env.scripts.length, 2);
  const api: FakeApi = { Player: class FakePlayer {} };
  env.windowLike.YT = api;
  env.windowLike.onYouTubeIframeAPIReady?.();
  assert.equal(await retry, api);
});


test('YouTube timeout restores the previous global callback when the API appeared without a ready event', async () => {
  const env = makeEnvironment();
  const load = createYouTubeIframeApiLoader<FakeApi>(20, 1);
  const previousReady = () => {};
  env.windowLike.onYouTubeIframeAPIReady = previousReady;

  const request = load(env.windowLike, env.documentLike);
  const api: FakeApi = { Player: class FakePlayer {} };
  env.windowLike.YT = api;

  assert.equal(await request, api);
  assert.equal(env.windowLike.onYouTubeIframeAPIReady, previousReady,
    'Timeout success must restore, not retain, the attempt callback');
  assert.equal(env.scripts[0]?.removed, false,
    'A script that exposed YT.Player must not be removed during fallback');
});

console.log('YouTube IFrame API bounded-retry and single-flight coverage: 5 runtime tests.');
