export interface RelatedVideoWindow {
  start: number;
  end: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
}

/**
 * Keep an unbounded recommendation queue while mounting only the rows near
 * the scroll viewport. Row dimensions match the 62px thumbnail plus 12px
 * vertical card padding; the 8px gap is included in the row pitch.
 */
export const RELATED_VIDEO_ROW_HEIGHT = 74;
export const RELATED_VIDEO_ROW_GAP = 8;
export const RELATED_VIDEO_ROW_PITCH = RELATED_VIDEO_ROW_HEIGHT + RELATED_VIDEO_ROW_GAP;
const RELATED_VIDEO_HEADER_HEIGHT = 52;
const RELATED_VIDEO_OVERSCAN_ROWS = 8;

export function getRelatedVideoWindow(
  totalItems: number,
  scrollTop: number,
  viewportHeight: number,
): RelatedVideoWindow {
  const safeTotal = Number.isFinite(totalItems)
    ? Math.max(0, Math.floor(totalItems))
    : 0;
  const safeScrollTop = Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0;
  const safeViewportHeight = Number.isFinite(viewportHeight)
    ? Math.max(160, viewportHeight)
    : 320;

  const firstVisible = Math.max(
    0,
    Math.floor(Math.max(0, safeScrollTop - RELATED_VIDEO_HEADER_HEIGHT) / RELATED_VIDEO_ROW_PITCH),
  );
  const windowCapacity = Math.ceil(safeViewportHeight / RELATED_VIDEO_ROW_PITCH)
    + RELATED_VIDEO_OVERSCAN_ROWS * 2;
  const start = Math.min(
    Math.max(0, safeTotal - windowCapacity),
    Math.max(0, firstVisible - RELATED_VIDEO_OVERSCAN_ROWS),
  );
  const end = Math.min(safeTotal, start + windowCapacity);
  const remaining = Math.max(0, safeTotal - end);

  return {
    start,
    end,
    // The flex gap before the first mounted row supplies the final 8px.
    topSpacerHeight: start > 0
      ? Math.max(0, start * RELATED_VIDEO_ROW_PITCH - RELATED_VIDEO_ROW_GAP)
      : 0,
    // The flex gap after the last mounted row supplies the first 8px.
    bottomSpacerHeight: remaining > 0
      ? Math.max(0, remaining * RELATED_VIDEO_ROW_PITCH - RELATED_VIDEO_ROW_GAP)
      : 0,
  };
}
