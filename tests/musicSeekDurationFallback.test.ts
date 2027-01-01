import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
const player = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');

assert.ok(store.includes('state.music.currentTrack.durationSec'),
  'Music seeking must fall back to the current track metadata duration.');
assert.ok(store.includes('Math.min(duration, seconds)'),
  'Music seek requests must clamp against the resolved duration.');
assert.ok(player.includes('seekMusicTo(Number(event.target.value))'),
  'The full-screen music progress slider must route changes through seekMusicTo.');
console.log('Music seek duration fallback: 3 assertions passed.');
