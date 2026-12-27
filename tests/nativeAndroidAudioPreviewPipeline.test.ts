import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const service = readFileSync('android/app/src/main/java/com/viluong/ai/business/NativeMusicPlaybackService.java', 'utf8');
const bridge = readFileSync('src/utils/capacitorBridge.ts', 'utf8');
const player = readFileSync('src/components/LiquidMediaPlayer.tsx', 'utf8');

// Native Media3 may accept a preview URL, but it must remain a distinct preview source.
assert.match(service, /String fullTrackUrl = item\.optString\("fullTrackAudioUrl"/);
assert.match(service, /String previewUrl = item\.optString\("audioPreviewUrl"/);
assert.match(service, /boolean isFullTrack = isHttpUrl\(fullTrackUrl\) && durationSec >= 60L/);
assert.match(service, /boolean isPreview = !isFullTrack && isHttpUrl\(previewUrl\)/);
assert.match(service, /if \(isPreview\) metadataBuilder\.setSubtitle\("Bản nghe thử"\)/);
assert.match(bridge, /fullTrackAudioUrl\?: string; audioPreviewUrl\?: string/);
assert.match(player, /\(item\.audioPreviewUrl && \/\^https\?:/);
assert.match(player, /\? \{ fullTrackAudioUrl: item\.fullTrackAudioUrl \}/);
assert.match(player, /: \{ audioPreviewUrl: item\.audioPreviewUrl \}/);
assert.match(service, /payload\.put\("audioPreviewUrl", active \? \(item\.optString\("fullTrackAudioUrl"/);

assert.match(player, /nativeMusicTrackIdRef\.current === track\.id && \(track\.fullTrackAudioUrl \|\| track\.audioPreviewUrl\)/,
  'Play, Pause and Seek commands must use the Native Media3 service for preview tracks too.');
assert.match(player, /hasValidFullTrack = Boolean\([\s\S]*?Number\(item\.durationSec\) >= 60[\s\S]*?\{ fullTrackAudioUrl: item\.fullTrackAudioUrl \}/,
  'An invalid full-track URL must not override a valid preview URL in the native queue.');

const mediaStore = readFileSync('src/services/mediaPlayerStore.ts', 'utf8');
assert.match(mediaStore, /const fullTrackAudioUrl = String\(item\.fullTrackAudioUrl \|\| ''\)/);
assert.match(mediaStore, /\.\.\.\(fullTrackAudioUrl \? \{ fullTrackAudioUrl \} : \{\}\)/);
assert.match(mediaStore, /\.\.\.\(audioPreviewUrl \? \{ audioPreviewUrl \} : \{\}\)/);
assert.match(mediaStore, /currentTrackIsNativeMedia = Boolean\(currentMusic\?\.audioPreviewUrl \|\| currentMusic\?\.fullTrackAudioUrl\)/,
  'Native stop events must clear restored full-track and preview state, but not unrelated YouTube tracks.');

console.log('Native Media3 preview/full-track separation and state restoration contract: 15 assertions passed.');
