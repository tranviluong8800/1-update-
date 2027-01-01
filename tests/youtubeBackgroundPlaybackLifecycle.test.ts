import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(
  process.cwd(),
  'src/components/useVideoPlayerEngine.ts',
), 'utf8');

assert.ok(source.includes('const pauseRequestedByUserRef = useRef(false);'),
  'The player must distinguish explicit user pause from Android lifecycle pause');

const pauseStart = source.indexOf('else if (event.data === 2) {');
const pauseEnd = source.indexOf('} else if (event.data === 0)', pauseStart);
assert.ok(pauseStart >= 0 && pauseEnd > pauseStart,
  'YouTube pause-state handler must remain present');
const pauseHandler = source.slice(pauseStart, pauseEnd);

assert.ok(pauseHandler.includes('document.hidden || nativeAppInForeground === false')
  && pauseHandler.includes('nativeIsAppInForeground()'),
  'Lifecycle pause detection must use native Activity state as well as document visibility, because visibilitychange can arrive late');
assert.ok(pauseHandler.includes('&& !userPaused && !interrupted'),
  'An explicit user pause or audio interruption must never be auto-resumed');
assert.ok(pauseHandler.includes('nativeSetWebViewMediaPlaybackActive(true)'),
  'A transient background pause must retain the WebView media foreground service');
assert.ok(pauseHandler.includes('event.target.playVideo()'),
  'The existing YouTube player must be resumed after the Android background transition');
assert.ok(pauseHandler.includes('return;'),
  'A lifecycle pause must not publish a false stopped state to the player UI');

assert.ok(source.includes('pauseRequestedByUserRef.current = Boolean(command.byUser)'),
  'Explicit user pause intent must be recorded before calling the YouTube iframe');

console.log('YouTube background playback lifecycle: 7 assertions passed.');
