import { useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

const UPPER_MIN_HEIGHT = 200;
const LOWER_MIN_HEIGHT = 180;
const SPLITTER_MIN_HEIGHT = 6;

interface UseUpperSplitterOptions {
  storageKey: string;
  initialHeight: number;
  disabled: boolean;
}

interface DragState {
  pointerId: number;
  startY: number;
  startHeight: number;
}

export interface UpperSplitterController {
  height: number;
  pageRef: RefObject<HTMLDivElement>;
  toolbarRef: RefObject<HTMLDivElement>;
  hintRef: RefObject<HTMLParagraphElement>;
  splitterRef: RefObject<HTMLDivElement>;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

function readUpperHeight(storageKey: string, initialHeight: number): number {
  if (typeof window === "undefined") return initialHeight;
  try {
    const saved = window.localStorage.getItem(storageKey);
    const parsed = saved === null ? Number.NaN : Number(saved);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : initialHeight;
  } catch {
    return initialHeight;
  }
}

function clampUpperHeight(height: number, maximum: number): number {
  return Math.round(
    Math.min(
      Math.max(height, UPPER_MIN_HEIGHT),
      Math.max(maximum, UPPER_MIN_HEIGHT),
    ),
  );
}

export function useUpperSplitter({
  storageKey,
  initialHeight,
  disabled,
}: UseUpperSplitterOptions): UpperSplitterController {
  const [upperHeight, setUpperHeight] = useState(() =>
    readUpperHeight(storageKey, initialHeight),
  );
  const [upperHeightMax, setUpperHeightMax] = useState(() =>
    typeof window === "undefined" ? UPPER_MIN_HEIGHT : window.innerHeight,
  );
  const pageRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLParagraphElement>(null);
  const splitterRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const currentStorageKey = useRef(storageKey);
  const initialHeightRef = useRef(initialHeight);
  initialHeightRef.current = initialHeight;
  const visibleUpperHeight = clampUpperHeight(upperHeight, upperHeightMax);

  useLayoutEffect(() => {
    if (currentStorageKey.current === storageKey) return;
    currentStorageKey.current = storageKey;
    setUpperHeight(readUpperHeight(storageKey, initialHeightRef.current));
  }, [storageKey]);

  useLayoutEffect(() => {
    if (disabled) return;
    const page = pageRef.current;
    const toolbar = toolbarRef.current;
    const splitter = splitterRef.current;
    if (!page || !toolbar || !splitter) return;
    const hint = hintRef.current;

    const updateMaximum = (): void => {
      const hintHeight = hint
        ? (() => {
            const style = window.getComputedStyle(hint);
            const margins =
              (Number.parseFloat(style.marginTop) || 0) +
              (Number.parseFloat(style.marginBottom) || 0);
            return hint.getBoundingClientRect().height + margins;
          })()
        : 0;
      const available =
        page.clientHeight -
        toolbar.getBoundingClientRect().height -
        Math.max(splitter.getBoundingClientRect().height, SPLITTER_MIN_HEIGHT) -
        hintHeight -
        LOWER_MIN_HEIGHT;
      setUpperHeightMax(Math.max(UPPER_MIN_HEIGHT, available));
    };

    const observer = new ResizeObserver(updateMaximum);
    observer.observe(page);
    observer.observe(toolbar);
    observer.observe(splitter);
    if (hint) observer.observe(hint);
    window.addEventListener("resize", updateMaximum);
    updateMaximum();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateMaximum);
    };
  }, [disabled]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (disabled) return;
    event.preventDefault();
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: visibleUpperHeight,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (disabled || !drag || drag.pointerId !== event.pointerId) return;
    setUpperHeight(
      clampUpperHeight(
        drag.startHeight + event.clientY - drag.startY,
        upperHeightMax,
      ),
    );
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (disabled || !drag || drag.pointerId !== event.pointerId) return;
    const next = clampUpperHeight(
      drag.startHeight + event.clientY - drag.startY,
      upperHeightMax,
    );
    setUpperHeight(next);
    try {
      window.localStorage.setItem(storageKey, String(next));
    } catch {}
    dragRef.current = null;
  };

  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (disabled || !drag || drag.pointerId !== event.pointerId) return;
    setUpperHeight(drag.startHeight);
    dragRef.current = null;
  };

  return {
    height: visibleUpperHeight,
    pageRef,
    toolbarRef,
    hintRef,
    splitterRef,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };
}

export function UpperSplitter({
  controller,
  disabled,
}: {
  controller: UpperSplitterController;
  disabled: boolean;
}): JSX.Element {
  return (
    <div
      className={`upper-splitter${disabled ? " hidden" : ""}`}
      ref={controller.splitterRef}
      role="separator"
      aria-orientation="horizontal"
      title="上下にドラッグして上段の高さを変えます"
      onPointerDown={controller.onPointerDown}
      onPointerMove={controller.onPointerMove}
      onPointerUp={controller.onPointerUp}
      onPointerCancel={controller.onPointerCancel}
    />
  );
}
