import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const surface = readFileSync('src/components/VideoPlayerSurface.tsx', 'utf8');
const tabWeb = readFileSync('src/components/TabWeb.tsx', 'utf8');

assert.ok(surface.includes('collapsed?: boolean'),
  'VideoPlayerSurface must expose the collapsed state.');
assert.ok(surface.includes('collapsed = false'),
  'The new collapsed layout behavior must remain opt-in for other player surfaces.');
assert.ok(surface.includes("placeholder.style.height = collapsed"),
  'Collapsing OnePlay must release the original inline layout height.');
assert.ok(surface.includes("portalHost.style.visibility = rect.width > 0 && (collapsed || rect.height > 0)"),
  'The floating mini-player portal must remain visible even though its placeholder has zero height.');
assert.ok(surface.includes('[portalHost, fullscreen, collapsed]'),
  'The portal must resync when collapsing and expanding.');
assert.ok(tabWeb.includes('collapsed={videoPopupCollapsed}'),
  'TabWeb must connect the mini-player collapsed state to the portal surface.');
const sizingStart = tabWeb.indexOf('const measureRemainingHeight = () =>');
const sizingEnd = tabWeb.indexOf('const scheduleMeasure = () =>', sizingStart);
const sizing = tabWeb.slice(sizingStart, sizingEnd);
assert.ok(tabWeb.includes('const panel = relatedVideosScrollRef.current;')
  && sizingStart >= 0 && sizingEnd > sizingStart
  && sizing.includes('panelRect.top - mainRect.top + main.scrollTop')
  && sizing.includes('main.clientHeight - relatedPanelContentTop - 8'),
  'Related videos must resize from their own top edge to the full app viewport bottom.');
assert.ok(!tabWeb.includes('videoHeadphoneMode || videoPopupCollapsed || !showMediaPlayer'),
  'The collapsed mini-player state must not disable full-height related-video sizing.');
assert.ok(tabWeb.includes("main.addEventListener('scroll', scheduleMeasure")
  && tabWeb.includes("observer?.observe(panel)"),
  'The viewport measurement must resync on parent scroll and panel/viewport layout changes.');
console.log('OnePlay collapsed-player full-height related-video layout regression passed.');
