/**
 * Zoom and pan maths for the structure graph views (Section 5.1, Phase 4).
 *
 * Pure functions. A site can hold thousands of routes, so the viewer draws the
 * whole map and lets the user zoom out to the floor, zoom in to a node, pan and
 * fit. Keeping the maths here means it can be tested without a browser.
 */

/** Zoomed out far enough to show a very wide map; zoomed in near a single node. */
export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 4;

export interface ViewportSize {
  width: number;
  height: number;
}

/** Bounds of the drawn node boxes, in layout coordinates. */
export interface ContentBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) {
    return 1;
  }
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Bounds of the node boxes, given node centres and the size of one box. */
export function contentBounds(
  centres: readonly { x: number; y: number }[],
  boxWidth: number,
  boxHeight: number,
): ContentBounds {
  if (centres.length === 0) {
    return { minX: 0, minY: 0, maxX: boxWidth, maxY: boxHeight, width: boxWidth, height: boxHeight };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const centre of centres) {
    minX = Math.min(minX, centre.x - boxWidth / 2);
    maxX = Math.max(maxX, centre.x + boxWidth / 2);
    minY = Math.min(minY, centre.y - boxHeight / 2);
    maxY = Math.max(maxY, centre.y + boxHeight / 2);
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** The largest zoom that fits the content in the viewport. Never magnifies past 1. */
export function fitZoom(bounds: ContentBounds, viewport: ViewportSize, padding = 28): number {
  const usableWidth = viewport.width - padding * 2;
  const usableHeight = viewport.height - padding * 2;
  if (bounds.width <= 0 || bounds.height <= 0 || usableWidth <= 0 || usableHeight <= 0) {
    return 1;
  }
  return clampZoom(Math.min(1, usableWidth / bounds.width, usableHeight / bounds.height));
}

/**
 * The pan that centres the content in the viewport for a given zoom, where a
 * layout point (x, y) is drawn at (pan.x + x * zoom, pan.y + y * zoom).
 */
export function centrePan(
  bounds: ContentBounds,
  viewport: ViewportSize,
  zoom: number,
): { x: number; y: number } {
  const centreX = bounds.minX + bounds.width / 2;
  const centreY = bounds.minY + bounds.height / 2;
  return { x: viewport.width / 2 - centreX * zoom, y: viewport.height / 2 - centreY * zoom };
}

/** Move a pan so a cursor point maps to the same layout point after a zoom change. */
export function zoomAboutPoint(
  pan: { x: number; y: number },
  point: { x: number; y: number },
  factor: number,
): { x: number; y: number } {
  return {
    x: point.x - (point.x - pan.x) * factor,
    y: point.y - (point.y - pan.y) * factor,
  };
}

const LOG_SPAN = Math.log(MAX_ZOOM / MIN_ZOOM);

/** Slider position (0-100) for a zoom, on a log scale so both ends are reachable. */
export function zoomToSlider(zoom: number): number {
  return Math.round((Math.log(clampZoom(zoom) / MIN_ZOOM) / LOG_SPAN) * 100);
}

/** The zoom for a slider position (0-100). Snaps the ends so 0/100 hit the limits exactly. */
export function sliderToZoom(value: number): number {
  const clamped = Math.min(100, Math.max(0, value));
  if (clamped === 0) {
    return MIN_ZOOM;
  }
  if (clamped === 100) {
    return MAX_ZOOM;
  }
  return clampZoom(MIN_ZOOM * Math.exp((clamped / 100) * LOG_SPAN));
}
