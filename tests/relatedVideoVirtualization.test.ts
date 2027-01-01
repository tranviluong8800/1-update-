import assert from 'node:assert/strict';
import {
  getRelatedVideoWindow,
  RELATED_VIDEO_ROW_HEIGHT,
  RELATED_VIDEO_ROW_GAP,
  RELATED_VIDEO_ROW_PITCH,
} from '../src/utils/relatedVideoWindow';

const viewportHeight = 420;
const hugeListSize = 25_000;
const start = getRelatedVideoWindow(hugeListSize, 0, viewportHeight);
assert.equal(start.start, 0);
assert.ok(start.end < 40, 'Initial render must mount only the viewport and overscan rows.');

const middle = getRelatedVideoWindow(hugeListSize, 120_000, viewportHeight);
assert.ok(middle.start > 1_000, 'The virtual window must follow a deep scroll position.');
assert.ok(middle.end - middle.start < 40, 'Deep scrolling must not mount the full queue.');
assert.ok(middle.topSpacerHeight > 0 && middle.bottomSpacerHeight > 0);

const end = getRelatedVideoWindow(hugeListSize, 10_000_000, viewportHeight);
assert.equal(end.end, hugeListSize);
assert.equal(end.bottomSpacerHeight, 0);
assert.ok(end.start < hugeListSize);

for (const scrollTop of [0, 500, 2_000, 30_000, 120_000, 1_000_000]) {
  const window = getRelatedVideoWindow(hugeListSize, scrollTop, viewportHeight);
  const visibleRows = window.end - window.start;
  const reconstructedHeight = window.topSpacerHeight
    + (window.start > 0 ? RELATED_VIDEO_ROW_GAP : 0)
    + visibleRows * RELATED_VIDEO_ROW_HEIGHT
    + Math.max(0, visibleRows - 1) * RELATED_VIDEO_ROW_GAP
    + (window.bottomSpacerHeight > 0 ? RELATED_VIDEO_ROW_GAP + window.bottomSpacerHeight : 0);
  const exactQueueHeight = hugeListSize * RELATED_VIDEO_ROW_HEIGHT
    + Math.max(0, hugeListSize - 1) * RELATED_VIDEO_ROW_GAP;
  assert.equal(reconstructedHeight, exactQueueHeight,
    'Virtual spacers must preserve the full scroll height without mounting every row.');
  assert.equal(RELATED_VIDEO_ROW_PITCH, RELATED_VIDEO_ROW_HEIGHT + RELATED_VIDEO_ROW_GAP);
}

console.log('Related-video virtualization: bounded mounting and stable scroll height passed.');
