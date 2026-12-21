import type { CanvasPoint, Viewport } from "../types";
import type { NodeSize } from "../layout";

export type Rect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type ViewportSize = { width: number; height: number };

export type ViewportBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function isUsableViewportSize(viewportSize: ViewportSize): boolean {
  return viewportSize.width > 0 && viewportSize.height > 0;
}

export function hasSavedViewport(viewport: Viewport): boolean {
  if (viewport.initialized !== undefined) return viewport.initialized;
  return viewport.x !== 0 || viewport.y !== 0 || viewport.zoom !== 1;
}

export function shouldResetViewportSession(
  previousSessionKey: string | null,
  nextSessionKey: string,
): boolean {
  return previousSessionKey !== null && previousSessionKey !== nextSessionKey;
}

export function shouldFollowCursor(
  initialViewPositioned: boolean,
  previousCursorId: string | null,
  nextCursorId: string,
): boolean {
  return (
    initialViewPositioned &&
    previousCursorId !== null &&
    previousCursorId !== nextCursorId
  );
}

export function computeCenteredScrollFromRects(
  currentScroll: CanvasPoint,
  targetRect: Rect,
  viewportRect: Rect,
): CanvasPoint {
  return {
    x: Math.max(
      0,
      currentScroll.x +
        targetRect.left +
        targetRect.width / 2 -
        (viewportRect.left + viewportRect.width / 2),
    ),
    y: Math.max(
      0,
      currentScroll.y +
        targetRect.top +
        targetRect.height / 2 -
        (viewportRect.top + viewportRect.height / 2),
    ),
  };
}

export function computeInitialScrollForRoot(
  rootPoint: CanvasPoint,
  rootSize: NodeSize,
  viewportSize: ViewportSize,
  zoom: number,
): CanvasPoint {
  return {
    x: Math.max(
      0,
      (rootPoint.x + rootSize.width / 2) * zoom - viewportSize.width / 2,
    ),
    y: Math.max(
      0,
      (rootPoint.y + rootSize.height / 2) * zoom - viewportSize.height / 2,
    ),
  };
}

export function computeFitViewport(
  bounds: ViewportBounds,
  viewportSize: ViewportSize,
  currentZoom: number,
  padding = 64,
  maxZoom = 2,
): Viewport {
  if (!isUsableViewportSize(viewportSize) || bounds.width <= 0 || bounds.height <= 0) {
    return { x: 0, y: 0, zoom: currentZoom, initialized: true };
  }
  const availableWidth = Math.max(1, viewportSize.width - padding * 2);
  const availableHeight = Math.max(1, viewportSize.height - padding * 2);
  const zoom = Math.min(maxZoom, Math.max(0.5, Math.min(
    availableWidth / bounds.width,
    availableHeight / bounds.height,
  )));
  return {
    x: Math.max(0, (bounds.x + bounds.width / 2) * zoom - viewportSize.width / 2),
    y: Math.max(0, (bounds.y + bounds.height / 2) * zoom - viewportSize.height / 2),
    zoom,
    initialized: true,
  };
}

// Preserve the world point under the pointer (or the center for toolbar zoom).
export function zoomAroundPoint(
  scroll: CanvasPoint,
  anchor: CanvasPoint,
  currentZoom: number,
  nextZoom: number,
): Viewport {
  const scale = nextZoom / currentZoom;
  return {
    x: Math.max(0, (scroll.x + anchor.x) * scale - anchor.x),
    y: Math.max(0, (scroll.y + anchor.y) * scale - anchor.y),
    zoom: nextZoom,
    initialized: true,
  };
}

export function scrollAfterResize(
  scroll: CanvasPoint,
  previous: ViewportSize,
  next: ViewportSize,
  selection?: ViewportBounds,
): CanvasPoint {
  function adjust(offset: number, before: number, after: number, start = -1, size = 0) {
    const centered = offset + (before - after) / 2;
    // Keep a previously visible selection in view without snapping back after a pan.
    if (start < offset || start + size > offset + before || size > after) return Math.max(0, centered);
    const margin = Math.min(20, (after - size) / 2);
    return Math.max(0, start + size + margin - after, Math.min(start - margin, centered));
  }
  return {
    x: adjust(scroll.x, previous.width, next.width, selection?.x, selection?.width),
    y: adjust(scroll.y, previous.height, next.height, selection?.y, selection?.height),
  };
}
