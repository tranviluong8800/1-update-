export interface VideoVisualViewportMetrics {
  width: number;
  height: number;
  offsetLeft?: number;
  offsetTop?: number;
}

export interface VideoViewportInsets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function positiveFinite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}

function nonNegativeFinite(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, value)
    : 0;
}

/**
 * Convert the live VisualViewport rectangle into CSS inset values for a
 * fixed fullscreen surface. Android WebView can report a changed viewport
 * after an orientation transition; these bounds let the surface follow it.
 */
export function computeVideoViewportInsets(
  layoutWidth: number,
  layoutHeight: number,
  visualViewport?: VideoVisualViewportMetrics | null,
): VideoViewportInsets {
  const safeLayoutWidth = positiveFinite(layoutWidth, positiveFinite(visualViewport?.width, 1));
  const safeLayoutHeight = positiveFinite(layoutHeight, positiveFinite(visualViewport?.height, 1));
  const left = Math.min(safeLayoutWidth, nonNegativeFinite(visualViewport?.offsetLeft));
  const top = Math.min(safeLayoutHeight, nonNegativeFinite(visualViewport?.offsetTop));
  const viewportWidth = positiveFinite(visualViewport?.width, safeLayoutWidth);
  const viewportHeight = positiveFinite(visualViewport?.height, safeLayoutHeight);

  return {
    left,
    top,
    right: Math.max(0, safeLayoutWidth - left - viewportWidth),
    bottom: Math.max(0, safeLayoutHeight - top - viewportHeight),
  };
}
