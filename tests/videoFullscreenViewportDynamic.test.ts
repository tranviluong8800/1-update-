import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computeVideoViewportInsets } from '../src/utils/videoFullscreenViewport';

const surface = readFileSync(resolve(process.cwd(), 'src/components/VideoPlayerSurface.tsx'), 'utf8');
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

assert.deepEqual(
  computeVideoViewportInsets(432, 960, { width: 432, height: 960, offsetLeft: 0, offsetTop: 0 }),
  { left: 0, top: 0, right: 0, bottom: 0 },
  'Portrait fullscreen must occupy the full current viewport.',
);
assert.deepEqual(
  computeVideoViewportInsets(854, 393, { width: 854, height: 393, offsetLeft: 0, offsetTop: 0 }),
  { left: 0, top: 0, right: 0, bottom: 0 },
  'Landscape fullscreen must recompute to the current landscape viewport.',
);
assert.deepEqual(
  computeVideoViewportInsets(854, 393, { width: 820, height: 381, offsetLeft: 12, offsetTop: 4 }),
  { left: 12, top: 4, right: 22, bottom: 8 },
  'A visual viewport inset must be applied on all four edges without leaving a gutter.',
);
assert.deepEqual(
  computeVideoViewportInsets(854, 393, null),
  { left: 0, top: 0, right: 0, bottom: 0 },
  'Browsers without VisualViewport must retain the full layout viewport.',
);
assert.deepEqual(
  computeVideoViewportInsets(854, 393, { width: Number.NaN, height: 0, offsetLeft: -10, offsetTop: Number.NaN }),
  { left: 0, top: 0, right: 0, bottom: 0 },
  'Invalid viewport metrics must safely fall back to the current layout viewport.',
);
assert.deepEqual(
  computeVideoViewportInsets(854, 393, { width: 900, height: 420, offsetLeft: 900, offsetTop: 500 }),
  { left: 854, top: 393, right: 0, bottom: 0 },
  'Offsets outside a shrinking viewport must be clamped rather than producing negative dimensions.',
);

for (const event of [
  "window.addEventListener('resize', scheduleViewportSync)",
  "window.addEventListener('orientationchange', scheduleViewportSync)",
  "visualViewport?.addEventListener('resize', scheduleViewportSync)",
  "visualViewport?.addEventListener('scroll', scheduleViewportSync)",
  "orientation?.addEventListener('change', scheduleViewportSync)",
  "viewportObserver.observe(document.documentElement)",
]) {
  assert.ok(surface.includes(event), `Fullscreen viewport must listen for ${event}`);
}
for (const edge of ['left', 'top', 'right', 'bottom']) {
  assert.ok(surface.includes(`--vl-video-viewport-${edge}`), `Fullscreen must sync the ${edge} viewport edge.`);
  assert.ok(css.includes(`var(--vl-video-viewport-${edge}, 0px)`), `CSS must apply the ${edge} viewport edge.`);
}


const cleanupStart = surface.indexOf('return () => {', surface.indexOf('previousFullscreenRef.current = fullscreen;'));
const cleanupEnd = surface.indexOf('    }, [fullscreen]);', cleanupStart);
const fullscreenCleanup = surface.slice(cleanupStart, cleanupEnd);
assert.ok(
  fullscreenCleanup.includes('placeholder.parentNode.insertBefore(node, placeholder);'),
  'Fullscreen cleanup must restore the existing player node at its original parent.',
);
assert.ok(
  fullscreenCleanup.includes('placeholder.parentNode.removeChild(placeholder);'),
  'Fullscreen cleanup must remove only the placeholder after restoring the player.',
);
assert.ok(
  !fullscreenCleanup.includes('placeholder.parentNode.removeChild(node);'),
  'Fullscreen cleanup must never remove the restored player node.',
);
assert.ok(
  surface.includes('if (!viewportSyncActive || viewportFrame !== null) return;'),
  'Late native acknowledgements must not schedule viewport work after cleanup.',
);
assert.ok(
  surface.includes('viewportSyncActive = false;'),
  'Fullscreen cleanup must invalidate pending and future viewport sync callbacks.',
);

console.log('Dynamic fullscreen viewport/orientation regression: 25 assertions passed.');
