import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { clamp } from "../utils/number";
import type { Viewport } from "../editor/types";
import {
  computeFitViewport,
  hasSavedViewport,
  scrollAfterResize,
  zoomAroundPoint,
  type ViewportBounds,
} from "../editor/domain/viewport";

type Params = {
  activeDocId: string;
  hydrated: boolean;
  mode: "normal" | "insert";
  disabled: boolean;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  initialViewport: Viewport;
  onViewportChange: (viewport: Viewport) => void;
};

export function useZoomPan({
  activeDocId,
  hydrated,
  mode,
  disabled,
  viewportRef,
  initialViewport,
  onViewportChange,
}: Params) {
  const [spaceDown, setSpaceDown] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const zoom = initialViewport.zoom;

  const panStartRef = useRef<{
    x: number;
    y: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const scrollPersistTimerRef = useRef<number | null>(null);
  const clearScrollPersistTimer = useCallback(() => {
    if (scrollPersistTimerRef.current === null) return;
    window.clearTimeout(scrollPersistTimerRef.current);
    scrollPersistTimerRef.current = null;
  }, []);

  const persistCurrentViewport = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    onViewportChange({
      x: viewport.scrollLeft,
      y: viewport.scrollTop,
      zoom,
      initialized: true,
    });
  }, [onViewportChange, viewportRef, zoom]);

  const onViewportScroll = useCallback(() => {
    clearScrollPersistTimer();
    scrollPersistTimerRef.current = window.setTimeout(() => {
      scrollPersistTimerRef.current = null;
      persistCurrentViewport();
    }, 180);
  }, [clearScrollPersistTimer, persistCurrentViewport]);

  useLayoutEffect(() => {
    clearScrollPersistTimer();
    const viewport = viewportRef.current;
    if (!viewport || !hasSavedViewport(initialViewport)) return;
    // Restore after the scaled canvas has its new size, never on ordinary scroll updates.
    viewport.scrollLeft = initialViewport.x;
    viewport.scrollTop = initialViewport.y;
    return clearScrollPersistTimer;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocId, hydrated, zoom, viewportRef, clearScrollPersistTimer]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return;
    let previous = { width: viewport.clientWidth, height: viewport.clientHeight };
    const observer = new ResizeObserver(() => {
      const next = { width: viewport.clientWidth, height: viewport.clientHeight };
      if (!next.width || !next.height || (previous.width === next.width && previous.height === next.height)) return;
      const selected = viewport.querySelector(".nodeInput, .nodeSelected, .stickyNoteSelected");
      const rect = selected?.getBoundingClientRect();
      const frame = viewport.getBoundingClientRect();
      const scroll = { x: viewport.scrollLeft, y: viewport.scrollTop };
      const position = scrollAfterResize(scroll, previous, next, rect && {
        x: rect.left - frame.left + scroll.x,
        y: rect.top - frame.top + scroll.y,
        width: rect.width,
        height: rect.height,
      });
      previous = next;
      viewport.scrollLeft = position.x;
      viewport.scrollTop = position.y;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [hydrated, viewportRef]);

  useEffect(() => {
    if (!disabled) return;
    setSpaceDown(false);
    setIsPanning(false);
    panStartRef.current = null;
  }, [disabled]);

  useEffect(() => {
    if (mode !== "normal") {
      setSpaceDown(false);
      setIsPanning(false);
      panStartRef.current = null;
    }
  }, [mode]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (disabled) return;
      if (mode !== "normal") return;
      if (event.code !== "Space") return;
      if (event.target instanceof Element && event.target.closest("button, summary, textarea, input")) return;
      event.preventDefault();
      setSpaceDown(true);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        setSpaceDown(false);
      }
    };

    const handleWindowBlur = () => {
      setSpaceDown(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [disabled, mode]);

  const viewportClassName = useMemo(() => {
    return (
      "editorViewport" +
      (spaceDown ? " editorViewportPannable" : "") +
      (isPanning ? " editorViewportPanning" : "")
    );
  }, [isPanning, spaceDown]);

  const panGestureActive = spaceDown || isPanning;

  const onViewportMouseDown = (event: React.MouseEvent) => {
    if (disabled || mode !== "normal") return;
    if (event.target instanceof Element && event.target.closest("textarea, input, button")) return;
    viewportRef.current?.focus({ preventScroll: true });
    if (!spaceDown && event.button !== 1) return;
    if (event.button !== 0 && event.button !== 1) return;

    event.preventDefault();
    const viewport = viewportRef.current;
    if (!viewport) return;

    setIsPanning(true);
    panStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const start = panStartRef.current;
      const currentViewport = viewportRef.current;
      if (!start || !currentViewport) return;
      moveEvent.preventDefault();
      const dx = moveEvent.clientX - start.x;
      const dy = moveEvent.clientY - start.y;
      currentViewport.scrollLeft = start.scrollLeft - dx;
      currentViewport.scrollTop = start.scrollTop - dy;
    };

    const handleMouseUp = () => {
      const currentViewport = viewportRef.current;
      if (currentViewport) {
        persistCurrentViewport();
      }
      setIsPanning(false);
      panStartRef.current = null;
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("blur", handleMouseUp);
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: false });
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("blur", handleMouseUp);
  };

  const applyViewport = useCallback((next: Viewport) => {
    clearScrollPersistTimer();
    const viewport = viewportRef.current;
    if (viewport && next.zoom === zoom) {
      viewport.scrollLeft = next.x;
      viewport.scrollTop = next.y;
    }
    onViewportChange(next);
  }, [clearScrollPersistTimer, onViewportChange, viewportRef, zoom]);

  const setZoom = useCallback((value: number, anchor?: { x: number; y: number }) => {
    const viewport = viewportRef.current;
    const nextZoom = clamp(value, 0.5, 2);
    if (!viewport || nextZoom === zoom) return;
    applyViewport(zoomAroundPoint(
      { x: viewport.scrollLeft, y: viewport.scrollTop },
      anchor ?? { x: viewport.clientWidth / 2, y: viewport.clientHeight / 2 },
      zoom,
      nextZoom,
    ));
  }, [applyViewport, viewportRef, zoom]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || disabled) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      setZoom(zoom * Math.exp(-event.deltaY * 0.002), {
        x: event.clientX - rect.left, y: event.clientY - rect.top,
      });
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [disabled, hydrated, setZoom, viewportRef, zoom]);

  const fitToWorldBounds = useCallback((bounds: ViewportBounds) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    applyViewport(computeFitViewport(
      bounds,
      { width: viewport.clientWidth, height: viewport.clientHeight },
      zoom,
    ));
  }, [applyViewport, viewportRef, zoom]);

  const centerOnWorldBounds = useCallback((bounds: ViewportBounds) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    applyViewport({
      x: Math.max(0, (bounds.x + bounds.width / 2) * zoom - viewport.clientWidth / 2),
      y: Math.max(0, (bounds.y + bounds.height / 2) * zoom - viewport.clientHeight / 2),
      zoom,
      initialized: true,
    });
  }, [applyViewport, viewportRef, zoom]);

  return {
    zoom,
    spaceDown,
    isPanning,
    panGestureActive,
    viewportClassName,
    onViewportMouseDown,
    onViewportScroll,
    zoomIn: () => setZoom(zoom * 1.15),
    zoomOut: () => setZoom(zoom / 1.15),
    resetZoom: () => setZoom(1),
    fitToWorldBounds,
    centerOnWorldBounds,
  };
}
