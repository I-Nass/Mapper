/**
 * Shared zoom / pan behaviour for the structure graph views (Section 5.1).
 *
 * Wheel zooms about the cursor, dragging the background pans, and Fit centres
 * the whole map. The same hook backs the 2D and the 3D view, so both behave
 * the same way when a site has thousands of routes.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

import type { ContentBounds } from "../../core/structure/viewport.ts";
import { centrePan, clampZoom, fitZoom, zoomAboutPoint } from "../../core/structure/viewport.ts";

export interface GraphViewportHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

export interface GraphViewport {
  ref: RefObject<HTMLDivElement | null>;
  size: { width: number; height: number };
  zoom: number;
  pan: { x: number; y: number };
  dragging: boolean;
  /** True when the last gesture was a drag, so the following click is ignored. */
  consumeDrag: () => boolean;
  zoomBy: (factor: number) => void;
  setZoom: (zoom: number) => void;
  fit: () => void;
  handlers: GraphViewportHandlers;
}

export interface GraphViewportOptions {
  padding?: number;
  /** Bump this to ask the view to fit again, for example when entering focus mode. */
  fitSignal?: number;
}

export function useGraphViewport(
  bounds: ContentBounds,
  options: GraphViewportOptions = {},
): GraphViewport {
  const padding = options.padding ?? 28;
  const fitSignal = options.fitSignal ?? 0;

  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoomState] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  const sizeRef = useRef(size);
  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  useEffect(() => {
    panRef.current = pan;
  }, [pan]);
  useEffect(() => {
    sizeRef.current = size;
  }, [size]);

  const drag = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null);
  const moved = useRef(false);

  const applyFit = useCallback(() => {
    const view = sizeRef.current;
    if (view.width <= 0 || view.height <= 0) {
      return;
    }
    const nextZoom = fitZoom(bounds, view, padding);
    const nextPan = centrePan(bounds, view, nextZoom);
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoomState(nextZoom);
    setPan(nextPan);
  }, [bounds, padding]);

  const applyZoom = useCallback((next: number, originX?: number, originY?: number) => {
    const current = zoomRef.current;
    const target = clampZoom(next);
    if (target === current) {
      return;
    }
    const view = sizeRef.current;
    const pointX = originX ?? view.width / 2;
    const pointY = originY ?? view.height / 2;
    const factor = target / current;
    const nextPan = zoomAboutPoint(panRef.current, { x: pointX, y: pointY }, factor);
    zoomRef.current = target;
    panRef.current = nextPan;
    setZoomState(target);
    setPan(nextPan);
  }, []);

  const zoomBy = useCallback((factor: number) => applyZoom(zoomRef.current * factor), [applyZoom]);
  const setZoom = useCallback((next: number) => applyZoom(next), [applyZoom]);
  const fit = useCallback(() => applyFit(), [applyFit]);

  // Measure the viewport so Fit knows how much room it has.
  useEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Fit on the first measure, when the node set changes, and when asked to.
  const fitMark = useRef<string | null>(null);
  useEffect(() => {
    if (size.width <= 0 || size.height <= 0) {
      return;
    }
    const mark = `${fitSignal}|${Math.round(bounds.width)}x${Math.round(bounds.height)}`;
    if (fitMark.current === mark) {
      return;
    }
    fitMark.current = mark;
    applyFit();
  }, [size, bounds, fitSignal, applyFit]);

  // Wheel zoom is attached natively so the page never scrolls instead.
  useEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      applyZoom(zoomRef.current * factor, event.clientX - rect.left, event.clientY - rect.top);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [applyZoom]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    // A press on a node is a selection, not a pan, so the click still lands.
    const target = event.target as Element | null;
    if (target !== null && target.closest("[data-graph-node]") !== null) {
      return;
    }
    element.setPointerCapture(event.pointerId);
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
      moved: false,
    };
    moved.current = false;
    setDragging(true);
  }, []);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current === null) {
      return;
    }
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!current.moved && Math.abs(dx) + Math.abs(dy) > 4) {
      current.moved = true;
      moved.current = true;
    }
    if (!current.moved) {
      return;
    }
    const next = { x: current.panX + dx, y: current.panY + dy };
    panRef.current = next;
    setPan(next);
  }, []);

  const endDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current === null) {
      return;
    }
    drag.current = null;
    setDragging(false);
    const element = ref.current;
    if (element !== null && element.hasPointerCapture(event.pointerId)) {
      element.releasePointerCapture(event.pointerId);
    }
  }, []);

  const consumeDrag = useCallback(() => {
    const wasDrag = moved.current;
    moved.current = false;
    return wasDrag;
  }, []);

  return {
    ref,
    size,
    zoom,
    pan,
    dragging,
    consumeDrag,
    zoomBy,
    setZoom,
    fit,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerLeave: endDrag,
    },
  };
}
