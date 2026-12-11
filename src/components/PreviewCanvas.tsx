import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useContainerSize } from '../hooks/useContainerSize';
import { drawBaseImage, drawRedactions, drawWatermark } from '../lib/canvasDrawing';
import {
  clientPointToImagePoint,
  computeFittedDimensions,
  computePreviewBackingSize,
  hitTestRedactions,
  isMeaningfulSelection,
  MIN_BOX_SIZE,
  moveBoxClamped,
  normalizeImageRect,
  resizeBoxClamped,
  type ResizeHandle,
} from '../lib/coordinates';
import type {
  DecodedImage,
  Point,
  RedactionBox,
  RedactionMode,
  RedactionSource,
  WatermarkConfig,
} from '../types/safeshare';

interface PreviewCanvasProps {
  image: DecodedImage;
  redactions: readonly RedactionBox[];
  activeMode: RedactionMode;
  watermark: WatermarkConfig;
  onAddRedaction: (rect: Omit<RedactionBox, 'id' | 'mode'>) => void;
  selectedId?: string | null;
  onSelectRedaction?: (id: string | null) => void;
  onUpdateRedaction?: (
    id: string,
    rect: { x: number; y: number; width: number; height: number },
  ) => void;
  onDeleteRedaction?: (id: string) => void;
}

interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type ActiveInteraction =
  | {
      kind: 'draw';
      pointerId: number;
      start: Point;
      current: Point;
    }
  | {
      kind: 'move';
      pointerId: number;
      boxId: string;
      initialBox: BoxRect;
      startPoint: Point;
      currentRect: BoxRect;
    }
  | {
      kind: 'resize';
      pointerId: number;
      boxId: string;
      handle: ResizeHandle;
      initialBox: BoxRect;
      cornerOffset: Point;
      currentRect: BoxRect;
    };

const SOURCE_LABELS: Record<RedactionSource, string> = {
  manual: 'Manual',
  aadhaar: 'Aadhaar',
  pan: 'PAN',
  dob: 'DOB',
  mobile: 'Mobile',
  vid: 'VID',
  qr: 'QR',
};

const HANDLE_CONFIG: ReadonlyArray<{
  handle: ResizeHandle;
  label: string;
  cursorClass: string;
}> = [
  { handle: 'nw', label: 'Resize top-left corner', cursorClass: 'cursor-nwse-resize' },
  { handle: 'ne', label: 'Resize top-right corner', cursorClass: 'cursor-nesw-resize' },
  { handle: 'sw', label: 'Resize bottom-left corner', cursorClass: 'cursor-nesw-resize' },
  { handle: 'se', label: 'Resize bottom-right corner', cursorClass: 'cursor-nwse-resize' },
];

const HANDLE_TOUCH_SIZE = 44;

function getCornerPoint(box: BoxRect, handle: ResizeHandle): Point {
  switch (handle) {
    case 'nw':
      return { x: box.x, y: box.y };
    case 'ne':
      return { x: box.x + box.width, y: box.y };
    case 'sw':
      return { x: box.x, y: box.y + box.height };
    case 'se':
      return { x: box.x + box.width, y: box.y + box.height };
  }
}

function getHandleStyles(
  handle: ResizeHandle,
  insetX: number,
  insetY: number,
): { buttonStyle: CSSProperties; dotStyle: CSSProperties; dotTransformClass: string } {
  const offset = HANDLE_TOUCH_SIZE;
  switch (handle) {
    case 'nw':
      return {
        buttonStyle: { left: insetX - offset, top: insetY - offset, width: offset, height: offset, touchAction: 'none' },
        dotStyle: { right: insetX, bottom: insetY },
        dotTransformClass: 'translate-x-1/2 translate-y-1/2',
      };
    case 'ne':
      return {
        buttonStyle: { right: insetX - offset, top: insetY - offset, width: offset, height: offset, touchAction: 'none' },
        dotStyle: { left: insetX, bottom: insetY },
        dotTransformClass: '-translate-x-1/2 translate-y-1/2',
      };
    case 'sw':
      return {
        buttonStyle: { left: insetX - offset, bottom: insetY - offset, width: offset, height: offset, touchAction: 'none' },
        dotStyle: { right: insetX, top: insetY },
        dotTransformClass: 'translate-x-1/2 -translate-y-1/2',
      };
    case 'se':
      return {
        buttonStyle: { right: insetX - offset, bottom: insetY - offset, width: offset, height: offset, touchAction: 'none' },
        dotStyle: { left: insetX, top: insetY },
        dotTransformClass: '-translate-x-1/2 -translate-y-1/2',
      };
  }
}

function rectsDiffer(a: BoxRect, b: BoxRect): boolean {
  return a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height;
}

export function PreviewCanvas({
  image,
  redactions,
  activeMode,
  watermark,
  onAddRedaction,
  selectedId = null,
  onSelectRedaction,
  onUpdateRedaction,
  onDeleteRedaction,
}: PreviewCanvasProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const redactionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const watermarkCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stageSize = useContainerSize(stageRef);
  const [interaction, setInteraction] = useState<ActiveInteraction | null>(null);

  useEffect(() => {
    setInteraction(null);
  }, [image]);

  useEffect(() => {
    setInteraction((prev) => {
      if (!prev || prev.kind === 'draw') {
        return prev;
      }
      const stillValid =
        selectedId === prev.boxId && redactions.some((box) => box.id === prev.boxId);
      return stillValid ? prev : null;
    });
  }, [selectedId, redactions]);

  const displaySize = useMemo(() => {
    const fallbackW = typeof window !== 'undefined' ? Math.max(280, window.innerWidth - 48) : 640;
    const fallbackH = typeof window !== 'undefined' ? Math.max(240, Math.round(window.innerHeight * 0.55)) : 420;
    const maxW = stageSize.width > 0 ? stageSize.width : fallbackW;
    const maxH = stageSize.height > 0 ? stageSize.height : fallbackH;
    return computeFittedDimensions(image.width, image.height, maxW, maxH);
  }, [image.width, image.height, stageSize.width, stageSize.height]);

  const backingSize = useMemo(() => {
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return computePreviewBackingSize(
      image.width,
      image.height,
      displaySize.width,
      displaySize.height,
      dpr,
    );
  }, [image.width, image.height, displaySize.width, displaySize.height]);

  const effectiveRedactions = useMemo(() => {
    if (!interaction || (interaction.kind !== 'move' && interaction.kind !== 'resize')) {
      return redactions;
    }
    return redactions.map((box) =>
      box.id === interaction.boxId ? { ...box, ...interaction.currentRect } : box,
    );
  }, [redactions, interaction]);

  const selectedBox = useMemo(() => {
    if (!selectedId) {
      return null;
    }
    return effectiveRedactions.find((box) => box.id === selectedId) ?? null;
  }, [effectiveRedactions, selectedId]);

  // Layer 1: Base image
  useEffect(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas || backingSize.width <= 0 || backingSize.height <= 0) return;

    canvas.width = backingSize.width;
    canvas.height = backingSize.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(
      backingSize.width / image.width,
      0,
      0,
      backingSize.height / image.height,
      0,
      0,
    );
    drawBaseImage(ctx, image.bitmap, image.width, image.height);
  }, [image, backingSize.width, backingSize.height]);

  // Layer 2: Redactions (includes live move/resize preview without pushing undo steps)
  useEffect(() => {
    const canvas = redactionCanvasRef.current;
    if (!canvas || backingSize.width <= 0 || backingSize.height <= 0) return;

    canvas.width = backingSize.width;
    canvas.height = backingSize.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.setTransform(
      backingSize.width / image.width,
      0,
      0,
      backingSize.height / image.height,
      0,
      0,
    );
    drawRedactions(ctx, image.bitmap, effectiveRedactions, image.width, image.height);
  }, [image, effectiveRedactions, backingSize.width, backingSize.height]);

  // Layer 3: Watermark
  useEffect(() => {
    const canvas = watermarkCanvasRef.current;
    if (!canvas || backingSize.width <= 0 || backingSize.height <= 0) return;

    canvas.width = backingSize.width;
    canvas.height = backingSize.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.setTransform(
      backingSize.width / image.width,
      0,
      0,
      backingSize.height / image.height,
      0,
      0,
    );
    drawWatermark(ctx, image.width, image.height, watermark);
  }, [image.width, image.height, watermark, backingSize.width, backingSize.height]);

  // Keyboard deletion (Delete / Backspace) and Escape deselection for selected box
  useEffect(() => {
    if (!selectedId) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && onDeleteRedaction) {
        const activeBox = redactions.find((box) => box.id === selectedId);
        if (!activeBox || activeBox.locked) {
          return;
        }
        e.preventDefault();
        onDeleteRedaction(selectedId);
      } else if (e.key === 'Escape' && onSelectRedaction) {
        e.preventDefault();
        onSelectRedaction(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedId, redactions, onDeleteRedaction, onSelectRedaction]);

  const getImagePointFromEvent = (clientX: number, clientY: number): Point | null => {
    const containerRect = containerRef.current?.getBoundingClientRect();
    if (!containerRect) {
      return null;
    }
    return clientPointToImagePoint(clientX, clientY, containerRect, image.width, image.height);
  };

  const handleCanvasPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    if (interaction !== null) {
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const point = clientPointToImagePoint(
      e.clientX,
      e.clientY,
      rect,
      image.width,
      image.height,
    );

    if (onSelectRedaction) {
      const imagePerScreen = rect.width > 0 ? image.width / rect.width : 1;
      const hitTolerance = (e.pointerType === 'mouse' ? 4 : 12) * imagePerScreen;
      const hit = hitTestRedactions(point, redactions, hitTolerance);
      if (hit) {
        e.preventDefault();
        onSelectRedaction(hit.id);
        return;
      }
      if (selectedId) {
        onSelectRedaction(null);
      }
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setInteraction({
      kind: 'draw',
      pointerId: e.pointerId,
      start: point,
      current: point,
    });
  };

  const handleCanvasPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!interaction || interaction.kind !== 'draw' || interaction.pointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const point = clientPointToImagePoint(
      e.clientX,
      e.clientY,
      rect,
      image.width,
      image.height,
    );

    setInteraction((prev) =>
      prev && prev.kind === 'draw' ? { ...prev, current: point } : prev,
    );
  };

  const finishCanvasDraw = (e: PointerEvent<HTMLCanvasElement>, commit: boolean) => {
    if (!interaction || interaction.kind !== 'draw' || interaction.pointerId !== e.pointerId) {
      return;
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const endPoint = commit
      ? clientPointToImagePoint(e.clientX, e.clientY, rect, image.width, image.height)
      : interaction.current;

    const normalized = commit
      ? normalizeImageRect(interaction.start, endPoint, image.width, image.height)
      : null;

    setInteraction(null);

    if (normalized && isMeaningfulSelection(normalized, rect.width, image.width)) {
      onAddRedaction(normalized);
    }
  };

  const handleOverlayBodyPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    e.stopPropagation();

    if (!selectedBox || interaction !== null) {
      return;
    }

    const point = getImagePointFromEvent(e.clientX, e.clientY);
    if (!point) {
      return;
    }

    // Allow clicking a higher-z-order box sitting on top of the selected box
    const exactTopHit = hitTestRedactions(point, redactions, 0);
    if (exactTopHit && exactTopHit.id !== selectedBox.id && onSelectRedaction) {
      const hitIdx = redactions.findIndex((box) => box.id === exactTopHit.id);
      const selectedIdx = redactions.findIndex((box) => box.id === selectedBox.id);
      if (hitIdx > selectedIdx) {
        e.preventDefault();
        onSelectRedaction(exactTopHit.id);
        return;
      }
    }

    if (selectedBox.locked || !onUpdateRedaction) {
      return;
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const initialBox: BoxRect = {
      x: selectedBox.x,
      y: selectedBox.y,
      width: selectedBox.width,
      height: selectedBox.height,
    };

    setInteraction({
      kind: 'move',
      pointerId: e.pointerId,
      boxId: selectedBox.id,
      initialBox,
      startPoint: point,
      currentRect: initialBox,
    });
  };

  const handleOverlayBodyPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!interaction || interaction.kind !== 'move' || interaction.pointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    const point = getImagePointFromEvent(e.clientX, e.clientY);
    if (!point) {
      return;
    }

    const dx = point.x - interaction.startPoint.x;
    const dy = point.y - interaction.startPoint.y;
    const nextRect = moveBoxClamped(interaction.initialBox, dx, dy, image.width, image.height);

    setInteraction((prev) =>
      prev && prev.kind === 'move' ? { ...prev, currentRect: nextRect } : prev,
    );
  };

  const finishOverlayBodyMove = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (!interaction || interaction.kind !== 'move' || interaction.pointerId !== e.pointerId) {
      return;
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const point = commit ? getImagePointFromEvent(e.clientX, e.clientY) : null;
    const finalRect =
      commit && point
        ? moveBoxClamped(
            interaction.initialBox,
            Math.round(point.x - interaction.startPoint.x),
            Math.round(point.y - interaction.startPoint.y),
            image.width,
            image.height,
          )
        : null;

    const { boxId, initialBox } = interaction;
    setInteraction(null);

    if (finalRect && rectsDiffer(initialBox, finalRect)) {
      onUpdateRedaction?.(boxId, finalRect);
    }
  };

  const handleResizePointerDown = (handle: ResizeHandle) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    e.stopPropagation();

    if (!selectedBox || selectedBox.locked || !onUpdateRedaction || interaction !== null) {
      return;
    }

    const point = getImagePointFromEvent(e.clientX, e.clientY);
    if (!point) {
      return;
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);

    const initialBox: BoxRect = {
      x: selectedBox.x,
      y: selectedBox.y,
      width: selectedBox.width,
      height: selectedBox.height,
    };
    const corner = getCornerPoint(initialBox, handle);

    setInteraction({
      kind: 'resize',
      pointerId: e.pointerId,
      boxId: selectedBox.id,
      handle,
      initialBox,
      cornerOffset: {
        x: corner.x - point.x,
        y: corner.y - point.y,
      },
      currentRect: initialBox,
    });
  };

  const handleResizePointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (!interaction || interaction.kind !== 'resize' || interaction.pointerId !== e.pointerId) {
      return;
    }
    e.preventDefault();
    const point = getImagePointFromEvent(e.clientX, e.clientY);
    if (!point) {
      return;
    }

    const nextRect = resizeBoxClamped(
      interaction.initialBox,
      interaction.handle,
      {
        x: point.x + interaction.cornerOffset.x,
        y: point.y + interaction.cornerOffset.y,
      },
      image.width,
      image.height,
      MIN_BOX_SIZE,
    );

    setInteraction((prev) =>
      prev && prev.kind === 'resize' ? { ...prev, currentRect: nextRect } : prev,
    );
  };

  const finishResize = (e: PointerEvent<HTMLButtonElement>, commit: boolean) => {
    if (!interaction || interaction.kind !== 'resize' || interaction.pointerId !== e.pointerId) {
      return;
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const point = commit ? getImagePointFromEvent(e.clientX, e.clientY) : null;
    const finalRect =
      commit && point
        ? resizeBoxClamped(
            interaction.initialBox,
            interaction.handle,
            {
              x: Math.round(point.x + interaction.cornerOffset.x),
              y: Math.round(point.y + interaction.cornerOffset.y),
            },
            image.width,
            image.height,
            MIN_BOX_SIZE,
          )
        : null;

    const { boxId, initialBox } = interaction;
    setInteraction(null);

    if (finalRect && rectsDiffer(initialBox, finalRect)) {
      onUpdateRedaction?.(boxId, finalRect);
    }
  };

  const draftRect = useMemo(() => {
    if (!interaction || interaction.kind !== 'draw') return null;
    return normalizeImageRect(interaction.start, interaction.current, image.width, image.height);
  }, [interaction, image.width, image.height]);

  const selectedOverlayMetrics = useMemo(() => {
    if (!selectedBox || displaySize.width <= 0 || displaySize.height <= 0) {
      return null;
    }
    const boxDisplayW = (selectedBox.width / image.width) * displaySize.width;
    const boxDisplayH = (selectedBox.height / image.height) * displaySize.height;
    const boxTopPx = (selectedBox.y / image.height) * displaySize.height;
    const boxBottomPx = boxTopPx + boxDisplayH;
    const insetX = Math.min(12, Math.max(4, Math.floor(boxDisplayW / 4)));
    const insetY = Math.min(12, Math.max(4, Math.floor(boxDisplayH / 4)));
    const badgePlacementClass =
      boxTopPx >= 24
        ? '-top-6 left-0'
        : boxBottomPx + 24 <= displaySize.height
          ? '-bottom-6 left-0'
          : 'top-1 left-1';
    return { insetX, insetY, badgePlacementClass };
  }, [selectedBox, image.width, image.height, displaySize.width, displaySize.height]);

  const canModifySelected = Boolean(selectedBox && !selectedBox.locked && onUpdateRedaction);

  return (
    <div className="glass-panel flex flex-col gap-2 rounded-2xl p-3 sm:p-4">
      <div
        ref={stageRef}
        className="flex h-[54vh] min-h-[260px] w-full items-center justify-center lg:h-[calc(100vh-14.5rem)] lg:min-h-[420px]"
      >
        {displaySize.width > 0 && displaySize.height > 0 && (
          <div
            ref={containerRef}
            className="relative shrink-0 select-none rounded-lg bg-slate-950 ring-1 ring-white/15 shadow-2xl"
            style={{
              width: displaySize.width,
              height: displaySize.height,
              touchAction: 'none',
            }}
          >
            <div className="absolute inset-0 overflow-hidden rounded-lg">
              <canvas
                ref={baseCanvasRef}
                data-layer="base"
                className="pointer-events-none absolute inset-0 block h-full w-full"
              />
              <canvas
                ref={redactionCanvasRef}
                data-layer="redactions"
                className="pointer-events-none absolute inset-0 block h-full w-full"
              />
              <canvas
                ref={watermarkCanvasRef}
                data-layer="watermark"
                aria-label="ID preview canvas. Drag to draw redaction rectangles, or tap a mask to adjust it."
                className="absolute inset-0 block h-full w-full cursor-crosshair"
                style={{ touchAction: 'none' }}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={(e) => finishCanvasDraw(e, true)}
                onPointerCancel={(e) => finishCanvasDraw(e, false)}
              />

              {draftRect && (
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute border-2 ${
                    activeMode === 'solid'
                      ? 'border-sky-400 bg-black/75'
                      : 'border-sky-400 bg-sky-400/20'
                  }`}
                  style={{
                    left: `${(draftRect.x / image.width) * 100}%`,
                    top: `${(draftRect.y / image.height) * 100}%`,
                    width: `${(draftRect.width / image.width) * 100}%`,
                    height: `${(draftRect.height / image.height) * 100}%`,
                  }}
                />
              )}
            </div>

            {selectedBox && selectedOverlayMetrics && (
              <div
                data-testid="selected-redaction-overlay"
                aria-label="Selected redaction mask"
                onPointerDown={handleOverlayBodyPointerDown}
                onPointerMove={handleOverlayBodyPointerMove}
                onPointerUp={(e) => finishOverlayBodyMove(e, true)}
                onPointerCancel={(e) => finishOverlayBodyMove(e, false)}
                className={`absolute z-10 border-2 border-sky-400 shadow-[0_0_0_1px_rgba(2,6,23,0.8)] ${
                  canModifySelected ? 'cursor-move' : 'cursor-default'
                }`}
                style={{
                  touchAction: 'none',
                  left: `${(selectedBox.x / image.width) * 100}%`,
                  top: `${(selectedBox.y / image.height) * 100}%`,
                  width: `${(selectedBox.width / image.width) * 100}%`,
                  height: `${(selectedBox.height / image.height) * 100}%`,
                }}
              >
                {(selectedBox.source || selectedBox.locked) && (
                  <span
                    className={`pointer-events-none absolute z-20 inline-flex items-center gap-1 whitespace-nowrap rounded bg-slate-950/90 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-sky-300 ring-1 ring-sky-400/50 shadow ${selectedOverlayMetrics.badgePlacementClass}`}
                  >
                    {selectedBox.source ? SOURCE_LABELS[selectedBox.source] : 'Mask'}
                    {selectedBox.locked ? ' (Locked)' : ''}
                  </span>
                )}

                {canModifySelected &&
                  HANDLE_CONFIG.map(({ handle, label, cursorClass }) => {
                    const { buttonStyle, dotStyle, dotTransformClass } = getHandleStyles(
                      handle,
                      selectedOverlayMetrics.insetX,
                      selectedOverlayMetrics.insetY,
                    );
                    return (
                      <button
                        key={handle}
                        type="button"
                        aria-label={label}
                        data-resize-handle={handle}
                        onPointerDown={handleResizePointerDown(handle)}
                        onPointerMove={handleResizePointerMove}
                        onPointerUp={(e) => finishResize(e, true)}
                        onPointerCancel={(e) => finishResize(e, false)}
                        className={`absolute z-20 bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${cursorClass}`}
                        style={buttonStyle}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute h-3 w-3 rounded-full border-2 border-sky-400 bg-white shadow-sm ${dotTransformClass}`}
                          style={dotStyle}
                        />
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        )}
      </div>

      <p className="text-center text-xs text-slate-400">
        Drag with mouse or finger to mask sensitive fields, or tap an existing mask to move, resize, or delete it.
      </p>
    </div>
  );
}
