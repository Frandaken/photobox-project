import React, { useEffect, useRef, useState } from "react";
import {
  getFontCssStack,
  resolveElementText,
} from "../utils/layoutElements.js";

const MIN_BOX_SIZE = 40;

const RESIZE_HANDLES = [
  { id: "nw", cursor: "nwse-resize" },
  { id: "n", cursor: "ns-resize" },
  { id: "ne", cursor: "nesw-resize" },
  { id: "e", cursor: "ew-resize" },
  { id: "se", cursor: "nwse-resize" },
  { id: "s", cursor: "ns-resize" },
  { id: "sw", cursor: "nesw-resize" },
  { id: "w", cursor: "ew-resize" },
];

/**
 * Crisp lightweight vector QR graphic for WYSIWYG layout positioning.
 */
function SampleQrSvg({ fgColor = "#13151F" }) {
  return (
    <svg
      viewBox="0 0 21 21"
      width="100%"
      height="100%"
      shapeRendering="crispEdges"
      style={{ display: "block" }}
      aria-hidden="true"
    >
      {/* Top-left finder */}
      <path
        fill={fgColor}
        fillRule="evenodd"
        d="M0 0h7v7H0V0zm1 1v5h5V1H1zm1 1h3v3H2V2z"
      />
      {/* Top-right finder */}
      <path
        fill={fgColor}
        fillRule="evenodd"
        d="M14 0h7v7h-7V0zm1 1v5h5V1h-5zm1 1h3v3h-3V2z"
      />
      {/* Bottom-left finder */}
      <path
        fill={fgColor}
        fillRule="evenodd"
        d="M0 14h7v7H0v-7zm1 1v5h5v-5H1zm1 1h3v3H2v-3z"
      />
      {/* Timing & data modules */}
      <path
        fill={fgColor}
        d="M8 1h1v2H8zm2 0h2v1h-2zm1 2h2v1h-2zM9 4h1v2H9zm2 1h2v2h-2zM8 7h2v1H8zm3 1h2v1h-2zM1 8h2v1H1zm3 1h3v1H4zm4 0h1v2H8zm2 1h3v1h-3zm4-1h2v2h-2zm3 0h2v1h-2zm2 1h2v2h-2zM1 11h1v2H1zm2 0h2v1H3zm3 1h2v1H6zm3-1h2v2H9zm3 1h2v1h-2zm3 0h1v2h-1zm2-1h3v1h-3zM8 14h2v2H8zm3 1h2v1h-2zm3-1h3v2h-3zm4 1h2v2h-2zM9 17h1v3H9zm2 0h2v2h-2zm3 1h2v2h-2zm3 0h3v1h-3zm1 2h2v1h-2z"
      />
    </svg>
  );
}

/**
 * Miniature proportional preview of a single layer (photo slot or QR/Text element)
 * inside the frame canvas.
 */
export function LayerMiniPreview({
  layout,
  slot,
  variant = "slot",
  isSelected = false,
}) {
  const cw = Math.max(100, Number(layout?.canvasWidth) || 1200);
  const ch = Math.max(100, Number(layout?.canvasHeight) || 1800);
  const ratio = cw / ch;

  let boxH = 46;
  let boxW = Math.round(boxH * ratio);
  if (boxW > 56) {
    boxW = 56;
    boxH = Math.max(20, Math.round(boxW / ratio));
  } else if (boxW < 18) {
    boxW = 18;
  }

  const boxWVal = Number(slot?.width) || 0;
  const boxHVal = variant === "qrcode" ? boxWVal : Number(slot?.height) || 0;
  const leftPct = ((Number(slot?.x) || 0) / cw) * 100;
  const topPct = ((Number(slot?.y) || 0) / ch) * 100;
  const widthPct = (boxWVal / cw) * 100;
  const heightPct = (boxHVal / ch) * 100;

  return (
    <div className="admin-layer-thumb-well" aria-hidden="true">
      <div
        className={`admin-layer-thumb-frame ${isSelected ? "is-selected" : ""}`}
        style={{ width: boxW, height: boxH }}
      >
        <div
          className={`admin-layer-thumb-slot ${
            variant === "qrcode"
              ? "is-qr"
              : variant === "text"
              ? "is-text"
              : ""
          } ${isSelected ? "is-selected" : ""}`}
          style={{
            left: `${leftPct}%`,
            top: `${topPct}%`,
            width: `${widthPct}%`,
            height: `${heightPct}%`,
          }}
        />
      </div>
    </div>
  );
}

/**
 * InteractiveFrameEditor
 * Editor visual langsung untuk menggeser (drag) dan mengubah ukuran (resize)
 * slot foto, QR code Nextcloud, dan teks kustom di dalam pratinjau frame
 * dengan snap magnetik ke tengah horizontal & vertikal.
 */
export default function InteractiveFrameEditor({
  layout,
  boothName = "Photobox",
  selectedItem,
  onSelectItem,
  onChangeSlot,
  onChangeElement,
  onCommit,
}) {
  const stageRef = useRef(null);
  const artboardRef = useRef(null);
  const interactionRef = useRef(null);
  const nudgeTimerRef = useRef(null);
  const nudgePendingRef = useRef(false);
  const latestNudgeRef = useRef(null);

  const [stageWidth, setStageWidth] = useState(300);
  const [snapGuides, setSnapGuides] = useState({ v: null, h: null });
  const [isDragging, setIsDragging] = useState(false);
  const [dimOverlay, setDimOverlay] = useState(false);
  const [snapToElements, setSnapToElements] = useState(true);

  const cw = Math.max(100, Number(layout?.canvasWidth) || 1200);
  const ch = Math.max(100, Number(layout?.canvasHeight) || 1800);
  const slots = Array.isArray(layout?.slots) ? layout.slots : [];
  const elements = Array.isArray(layout?.elements) ? layout.elements : [];
  const hasOverlay = Boolean(layout?.frameOverlayUrl);
  const skipBg = Boolean(hasOverlay && layout?.useBackground === false);

  // Ukur lebar kontainer agar artboard selalu proporsional 1:1 tanpa distorsi
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = () => {
      const w = el.clientWidth - 32;
      if (w > 80) setStageWidth(w);
    };
    updateSize();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  const maxH = 420;
  const maxW = Math.max(140, stageWidth);
  const scale = Math.min(maxW / cw, maxH / ch);
  const artboardW = Math.max(80, Math.round(cw * scale));
  const artboardH = Math.max(80, Math.round(ch * scale));

  const startInteraction = (e, kind, idx, mode, handle = null) => {
    const item = kind === "element" ? elements[idx] : slots[idx];
    const board = artboardRef.current;
    if (!item || !board) return;

    e.stopPropagation();
    e.preventDefault();
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
    ) {
      document.activeElement.blur();
    }
    onSelectItem({ kind, index: idx });

    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);

    const isFixedSquare = kind === "element" && item.type === "qrcode";
    const startW = Math.max(MIN_BOX_SIZE, Number(item.width) || 160);
    const startH = isFixedSquare
      ? startW
      : Math.max(MIN_BOX_SIZE, Number(item.height) || 80);

    // Kumpulkan garis referensi (kiri/tengah/kanan & atas/tengah/bawah) dari semua elemen lain
    const otherXTargets = [];
    const otherYTargets = [];

    slots.forEach((s, i) => {
      if (kind === "slot" && i === idx) return;
      const sx = Number(s.x) || 0;
      const sy = Number(s.y) || 0;
      const sw = Math.max(MIN_BOX_SIZE, Number(s.width) || 0);
      const sh = Math.max(MIN_BOX_SIZE, Number(s.height) || 0);
      otherXTargets.push(sx, sx + sw / 2, sx + sw);
      otherYTargets.push(sy, sy + sh / 2, sy + sh);
    });

    elements.forEach((el, i) => {
      if (kind === "element" && i === idx) return;
      const ex = Number(el.x) || 0;
      const ey = Number(el.y) || 0;
      const ew = Math.max(MIN_BOX_SIZE, Number(el.width) || 0);
      const eh =
        el.type === "qrcode"
          ? ew
          : Math.max(MIN_BOX_SIZE, Number(el.height) || 0);
      otherXTargets.push(ex, ex + ew / 2, ex + ew);
      otherYTargets.push(ey, ey + eh / 2, ey + eh);
    });

    interactionRef.current = {
      pointerId: e.pointerId,
      kind,
      idx,
      mode,
      handle,
      isFixedSquare,
      otherXTargets,
      otherYTargets,
      startClientX: e.clientX,
      startClientY: e.clientY,
      pxPerCanvasX: rect.width / cw,
      pxPerCanvasY: rect.height / ch,
      startBox: {
        ...item,
        x: Number(item.x) || 0,
        y: Number(item.y) || 0,
        width: startW,
        height: startH,
      },
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e) => {
    const state = interactionRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const dx = (e.clientX - state.startClientX) / state.pxPerCanvasX;
    const dy = (e.clientY - state.startClientY) / state.pxPerCanvasY;
    const disableSnap = e.altKey;

    const snapTolX = Math.max(10, Math.round(cw * 0.018));
    const snapTolY = Math.max(10, Math.round(ch * 0.018));

    let snappedV = null;
    let snappedH = null;

    const { startBox, mode, handle, isFixedSquare, otherXTargets, otherYTargets } =
      state;
    let nextX = startBox.x;
    let nextY = startBox.y;
    let nextW = startBox.width;
    let nextH = startBox.height;

    const findBestEdgeSnap = (edgePos, centerPos, otherTargets, tol) => {
      let best = null;
      const centerDiff = centerPos - edgePos;
      if (Math.abs(centerDiff) <= tol) {
        best = {
          delta: centerDiff,
          abs: Math.abs(centerDiff),
          guide: { pos: centerPos, kind: "center" },
        };
      }
      if (snapToElements) {
        for (const target of otherTargets) {
          const diff = target - edgePos;
          const abs = Math.abs(diff);
          if (abs <= tol && (!best || abs < best.abs)) {
            best = {
              delta: diff,
              abs,
              guide: { pos: target, kind: "element" },
            };
          }
        }
      }
      return best;
    };

    if (mode === "move") {
      nextX = Math.round(startBox.x + dx);
      nextY = Math.round(startBox.y + dy);

      if (!disableSnap) {
        // Vertical (X) snap: canvas center + optional other elements (left/center/right)
        let bestX = null;
        const centerDiffX = cw / 2 - (nextX + nextW / 2);
        if (Math.abs(centerDiffX) <= snapTolX) {
          bestX = {
            delta: centerDiffX,
            abs: Math.abs(centerDiffX),
            guide: { pos: cw / 2, kind: "center" },
          };
        }
        if (snapToElements) {
          const anchorsX = [nextX, nextX + nextW / 2, nextX + nextW];
          for (const anchor of anchorsX) {
            for (const target of otherXTargets) {
              const diff = target - anchor;
              const abs = Math.abs(diff);
              if (abs <= snapTolX && (!bestX || abs < bestX.abs)) {
                bestX = {
                  delta: diff,
                  abs,
                  guide: { pos: target, kind: "element" },
                };
              }
            }
          }
        }
        if (bestX) {
          nextX = Math.round(nextX + bestX.delta);
          snappedV = bestX.guide;
        }

        // Horizontal (Y) snap: canvas center + optional other elements (top/center/bottom)
        let bestY = null;
        const centerDiffY = ch / 2 - (nextY + nextH / 2);
        if (Math.abs(centerDiffY) <= snapTolY) {
          bestY = {
            delta: centerDiffY,
            abs: Math.abs(centerDiffY),
            guide: { pos: ch / 2, kind: "center" },
          };
        }
        if (snapToElements) {
          const anchorsY = [nextY, nextY + nextH / 2, nextY + nextH];
          for (const anchor of anchorsY) {
            for (const target of otherYTargets) {
              const diff = target - anchor;
              const abs = Math.abs(diff);
              if (abs <= snapTolY && (!bestY || abs < bestY.abs)) {
                bestY = {
                  delta: diff,
                  abs,
                  guide: { pos: target, kind: "element" },
                };
              }
            }
          }
        }
        if (bestY) {
          nextY = Math.round(nextY + bestY.delta);
          snappedH = bestY.guide;
        }
      }

      nextX = Math.max(-nextW + 40, Math.min(cw - 40, nextX));
      nextY = Math.max(-nextH + 40, Math.min(ch - 40, nextY));
    } else if (mode === "resize" && handle) {
      const hasW = handle.includes("w");
      const hasE = handle.includes("e");
      const hasN = handle.includes("n");
      const hasS = handle.includes("s");

      if (isFixedSquare) {
        // Kunci rasio 1:1 (persegi) untuk QR Code pada semua 8 handle
        const startLeft = startBox.x;
        const startTop = startBox.y;
        const startRight = startBox.x + startBox.width;
        const startBottom = startBox.y + startBox.height;
        const startSize = startBox.width;

        const isCorner = (hasW || hasE) && (hasN || hasS);
        let size = startSize;

        if (isCorner) {
          const candW = hasE ? startSize + dx : startSize - dx;
          const candH = hasS ? startSize + dy : startSize - dy;
          size =
            Math.abs(candW - startSize) >= Math.abs(candH - startSize)
              ? candW
              : candH;
          size = Math.max(MIN_BOX_SIZE, Math.round(size));

          if (!disableSnap) {
            const curXEdge = hasE ? startLeft + size : startRight - size;
            const curYEdge = hasS ? startTop + size : startBottom - size;
            const snapX = findBestEdgeSnap(
              curXEdge,
              cw / 2,
              otherXTargets,
              snapTolX
            );
            const snapY = findBestEdgeSnap(
              curYEdge,
              ch / 2,
              otherYTargets,
              snapTolY
            );

            if (snapX && (!snapY || snapX.abs <= snapY.abs)) {
              const targetX = snapX.guide.pos;
              const snappedSize = Math.round(
                hasE ? targetX - startLeft : startRight - targetX
              );
              if (snappedSize >= MIN_BOX_SIZE) {
                size = snappedSize;
                snappedV = snapX.guide;
              }
            } else if (snapY) {
              const targetY = snapY.guide.pos;
              const snappedSize = Math.round(
                hasS ? targetY - startTop : startBottom - targetY
              );
              if (snappedSize >= MIN_BOX_SIZE) {
                size = snappedSize;
                snappedH = snapY.guide;
              }
            }
          }

          nextX = hasE ? startLeft : startRight - size;
          nextY = hasS ? startTop : startBottom - size;
          nextW = size;
          nextH = size;
        } else if (hasE || hasW) {
          size = Math.max(
            MIN_BOX_SIZE,
            Math.round(hasE ? startSize + dx : startSize - dx)
          );
          if (!disableSnap) {
            const curXEdge = hasE ? startLeft + size : startRight - size;
            const snapX = findBestEdgeSnap(
              curXEdge,
              cw / 2,
              otherXTargets,
              snapTolX
            );
            if (snapX) {
              const snappedSize = Math.round(
                hasE
                  ? snapX.guide.pos - startLeft
                  : startRight - snapX.guide.pos
              );
              if (snappedSize >= MIN_BOX_SIZE) {
                size = snappedSize;
                snappedV = snapX.guide;
              }
            }
          }
          nextX = hasE ? startLeft : startRight - size;
          nextY = Math.round(startTop + startSize / 2 - size / 2);
          nextW = size;
          nextH = size;
        } else {
          // hasN || hasS
          size = Math.max(
            MIN_BOX_SIZE,
            Math.round(hasS ? startSize + dy : startSize - dy)
          );
          if (!disableSnap) {
            const curYEdge = hasS ? startTop + size : startBottom - size;
            const snapY = findBestEdgeSnap(
              curYEdge,
              ch / 2,
              otherYTargets,
              snapTolY
            );
            if (snapY) {
              const snappedSize = Math.round(
                hasS
                  ? snapY.guide.pos - startTop
                  : startBottom - snapY.guide.pos
              );
              if (snappedSize >= MIN_BOX_SIZE) {
                size = snappedSize;
                snappedH = snapY.guide;
              }
            }
          }
          nextX = Math.round(startLeft + startSize / 2 - size / 2);
          nextY = hasS ? startTop : startBottom - size;
          nextW = size;
          nextH = size;
        }
      } else {
        let left = startBox.x;
        let top = startBox.y;
        let right = startBox.x + startBox.width;
        let bottom = startBox.y + startBox.height;

        if (hasW) {
          left = Math.min(right - MIN_BOX_SIZE, Math.round(startBox.x + dx));
        }
        if (hasE) {
          right = Math.max(
            left + MIN_BOX_SIZE,
            Math.round(startBox.x + startBox.width + dx)
          );
        }
        if (hasN) {
          top = Math.min(bottom - MIN_BOX_SIZE, Math.round(startBox.y + dy));
        }
        if (hasS) {
          bottom = Math.max(
            top + MIN_BOX_SIZE,
            Math.round(startBox.y + startBox.height + dy)
          );
        }

        if (!disableSnap && (hasW || hasE)) {
          const curCenterX = (left + right) / 2;
          const movingEdge = hasE ? right : left;
          const edgeSnap = findBestEdgeSnap(
            movingEdge,
            cw / 2,
            otherXTargets,
            snapTolX
          );
          const symDiff = Math.abs(curCenterX - cw / 2);

          if (
            edgeSnap &&
            (symDiff > snapTolX || edgeSnap.abs <= symDiff)
          ) {
            if (hasE && edgeSnap.guide.pos - left >= MIN_BOX_SIZE) {
              right = Math.round(edgeSnap.guide.pos);
              snappedV = edgeSnap.guide;
            } else if (hasW && right - edgeSnap.guide.pos >= MIN_BOX_SIZE) {
              left = Math.round(edgeSnap.guide.pos);
              snappedV = edgeSnap.guide;
            }
          } else if (symDiff <= snapTolX) {
            if (hasE && cw - left - left >= MIN_BOX_SIZE) {
              right = Math.round(cw - left);
              snappedV = { pos: cw / 2, kind: "center" };
            } else if (hasW && right - (cw - right) >= MIN_BOX_SIZE) {
              left = Math.round(cw - right);
              snappedV = { pos: cw / 2, kind: "center" };
            }
          }
        }

        if (!disableSnap && (hasN || hasS)) {
          const curCenterY = (top + bottom) / 2;
          const movingEdge = hasS ? bottom : top;
          const edgeSnap = findBestEdgeSnap(
            movingEdge,
            ch / 2,
            otherYTargets,
            snapTolY
          );
          const symDiff = Math.abs(curCenterY - ch / 2);

          if (
            edgeSnap &&
            (symDiff > snapTolY || edgeSnap.abs <= symDiff)
          ) {
            if (hasS && edgeSnap.guide.pos - top >= MIN_BOX_SIZE) {
              bottom = Math.round(edgeSnap.guide.pos);
              snappedH = edgeSnap.guide;
            } else if (hasN && bottom - edgeSnap.guide.pos >= MIN_BOX_SIZE) {
              top = Math.round(edgeSnap.guide.pos);
              snappedH = edgeSnap.guide;
            }
          } else if (symDiff <= snapTolY) {
            if (hasS && ch - top - top >= MIN_BOX_SIZE) {
              bottom = Math.round(ch - top);
              snappedH = { pos: ch / 2, kind: "center" };
            } else if (hasN && bottom - (ch - bottom) >= MIN_BOX_SIZE) {
              top = Math.round(ch - bottom);
              snappedH = { pos: ch / 2, kind: "center" };
            }
          }
        }

        nextX = left;
        nextY = top;
        nextW = Math.max(MIN_BOX_SIZE, right - left);
        nextH = Math.max(MIN_BOX_SIZE, bottom - top);
      }
    }

    state.moved = true;
    setSnapGuides({ v: snappedV, h: snappedH });

    const updated = {
      ...startBox,
      x: nextX,
      y: nextY,
      width: nextW,
      height: nextH,
    };

    if (state.kind === "element") {
      onChangeElement?.(state.idx, updated);
    } else {
      onChangeSlot?.(state.idx, updated);
    }
  };

  const endInteraction = (e) => {
    const state = interactionRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const didMove = state.moved;
    interactionRef.current = null;
    setIsDragging(false);
    setSnapGuides({ v: null, h: null });
    if (didMove) {
      onCommit?.();
    }
  };

  const activeBox =
    selectedItem?.kind === "element"
      ? elements[selectedItem.index] || null
      : selectedItem?.kind === "slot"
      ? slots[selectedItem.index] || null
      : null;

  const activeIsQr =
    selectedItem?.kind === "element" && activeBox?.type === "qrcode";

  const activeLabel = activeBox
    ? selectedItem.kind === "element"
      ? activeBox.label ||
        (activeBox.type === "qrcode" ? "QR Nextcloud" : `Teks ${selectedItem.index + 1}`)
      : activeBox.label || `Foto ${selectedItem.index + 1}`
    : null;

  const centerSelectedBox = (axis) => {
    if (!selectedItem || !activeBox) return;
    const w = Math.max(MIN_BOX_SIZE, Number(activeBox.width) || 160);
    const h = activeIsQr
      ? w
      : Math.max(MIN_BOX_SIZE, Number(activeBox.height) || 80);
    const updated = {
      ...activeBox,
      width: w,
      height: h,
      x: axis === "x" ? Math.round((cw - w) / 2) : Number(activeBox.x) || 0,
      y: axis === "y" ? Math.round((ch - h) / 2) : Number(activeBox.y) || 0,
    };
    if (selectedItem.kind === "element") {
      onChangeElement?.(selectedItem.index, updated, true);
    } else {
      onChangeSlot?.(selectedItem.index, updated, true);
    }
  };

  latestNudgeRef.current = {
    selectedItem,
    slots,
    elements,
    cw,
    ch,
    onChangeSlot,
    onChangeElement,
    onCommit,
  };

  // Geser elemen / slot terpilih menggunakan tombol panah (1px, Shift+Panah = 10px)
  useEffect(() => {
    const isArrowKey = (key) =>
      key === "ArrowUp" ||
      key === "ArrowDown" ||
      key === "ArrowLeft" ||
      key === "ArrowRight";

    const isEditableTarget = (target) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return true;
      }
      if (target.isContentEditable) return true;
      return Boolean(
        target.closest("input, textarea, select, [contenteditable='true']")
      );
    };

    const flushNudgeCommit = () => {
      if (nudgeTimerRef.current) {
        clearTimeout(nudgeTimerRef.current);
        nudgeTimerRef.current = null;
      }
      if (nudgePendingRef.current) {
        nudgePendingRef.current = false;
        latestNudgeRef.current?.onCommit?.();
      }
    };

    const handleKeyDown = (e) => {
      if (!isArrowKey(e.key)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (interactionRef.current) return;
      if (isEditableTarget(e.target)) return;

      const ctx = latestNudgeRef.current;
      if (!ctx?.selectedItem) return;

      const { kind, index } = ctx.selectedItem;
      const box = kind === "element" ? ctx.elements[index] : ctx.slots[index];
      if (!box) return;

      e.preventDefault();

      const step = e.shiftKey ? 10 : 1;
      const dx =
        e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy =
        e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;

      const isQr = kind === "element" && box.type === "qrcode";
      const w = Math.max(MIN_BOX_SIZE, Number(box.width) || 160);
      const h = isQr ? w : Math.max(MIN_BOX_SIZE, Number(box.height) || 80);

      const nextX = Math.max(
        -w + 40,
        Math.min(ctx.cw - 40, Math.round((Number(box.x) || 0) + dx))
      );
      const nextY = Math.max(
        -h + 40,
        Math.min(ctx.ch - 40, Math.round((Number(box.y) || 0) + dy))
      );

      const updated = {
        ...box,
        x: nextX,
        y: nextY,
        width: w,
        height: h,
      };

      if (kind === "element") {
        ctx.onChangeElement?.(index, updated, false);
      } else {
        ctx.onChangeSlot?.(index, updated, false);
      }

      nudgePendingRef.current = true;
      if (nudgeTimerRef.current) clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = setTimeout(flushNudgeCommit, 350);
    };

    const handleKeyUp = (e) => {
      if (isArrowKey(e.key) && nudgePendingRef.current) {
        flushNudgeCommit();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      if (nudgeTimerRef.current) {
        clearTimeout(nudgeTimerRef.current);
        nudgeTimerRef.current = null;
      }
    };
  }, []);

  return (
    <div className="admin-editor-wrap">
      <div
        ref={stageRef}
        className="admin-canvas-stage"
        onPointerMove={handlePointerMove}
        onPointerUp={endInteraction}
        onPointerCancel={endInteraction}
      >
        <div
          ref={artboardRef}
          className={`admin-artboard ${skipBg ? "is-transparent-bg" : ""} ${
            isDragging ? "is-dragging" : ""
          }`}
          style={{ width: artboardW, height: artboardH }}
          onPointerDown={() => onSelectItem(null)}
        >
          {/* Layer 1: Isi slot foto (berada di bawah overlay seperti hasil cetak asli) */}
          {slots.map((slot, i) => {
            const leftPct = ((Number(slot.x) || 0) / cw) * 100;
            const topPct = ((Number(slot.y) || 0) / ch) * 100;
            const widthPct = ((Number(slot.width) || 0) / cw) * 100;
            const heightPct = ((Number(slot.height) || 0) / ch) * 100;
            const isSelected =
              selectedItem?.kind === "slot" && selectedItem.index === i;

            return (
              <div
                key={`fill-${i}`}
                className={`admin-artboard-slot-fill ${
                  isSelected ? "is-selected" : ""
                }`}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                }}
              />
            );
          })}

          {/* Layer 2: Gambar Overlay PNG/JPG */}
          {hasOverlay && (
            <img
              src={layout.frameOverlayUrl}
              alt="Overlay Frame"
              draggable={false}
              className="admin-artboard-overlay"
              style={{ opacity: dimOverlay ? 0.45 : 1 }}
            />
          )}

          {/* Layer 3: Garis Snap Tengah & Snap Antar Elemen */}
          {snapGuides.v && (
            <div
              className={`admin-snap-guide-v ${
                snapGuides.v.kind === "element" ? "is-element" : ""
              }`}
              style={{ left: `${(snapGuides.v.pos / cw) * 100}%` }}
              aria-hidden="true"
            >
              <span className="admin-snap-tag">
                {snapGuides.v.kind === "center" ? "Tengah X" : "Sejajar X"}
              </span>
            </div>
          )}
          {snapGuides.h && (
            <div
              className={`admin-snap-guide-h ${
                snapGuides.h.kind === "element" ? "is-element" : ""
              }`}
              style={{ top: `${(snapGuides.h.pos / ch) * 100}%` }}
              aria-hidden="true"
            >
              <span className="admin-snap-tag">
                {snapGuides.h.kind === "center" ? "Tengah Y" : "Sejajar Y"}
              </span>
            </div>
          )}

          {/* Layer 4: Kotak Interaktif Slot Foto */}
          {slots.map((slot, i) => {
            const leftPct = ((Number(slot.x) || 0) / cw) * 100;
            const topPct = ((Number(slot.y) || 0) / ch) * 100;
            const widthPct = ((Number(slot.width) || 0) / cw) * 100;
            const heightPct = ((Number(slot.height) || 0) / ch) * 100;
            const isSelected =
              selectedItem?.kind === "slot" && selectedItem.index === i;

            return (
              <div
                key={`ctrl-slot-${i}`}
                className={`admin-artboard-slot ${
                  isSelected ? "is-selected" : ""
                }`}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                  zIndex: isSelected ? 22 : 12 + i,
                }}
                onPointerDown={(e) => startInteraction(e, "slot", i, "move")}
              >
                <span className="admin-artboard-slot-label">
                  {slot.label || `Foto ${i + 1}`}
                </span>

                {isSelected &&
                  RESIZE_HANDLES.map((h) => (
                    <span
                      key={h.id}
                      className={`admin-resize-handle is-${h.id}`}
                      style={{ cursor: h.cursor }}
                      onPointerDown={(e) =>
                        startInteraction(e, "slot", i, "resize", h.id)
                      }
                      aria-label={`Ubah ukuran ${h.id}`}
                    />
                  ))}
              </div>
            );
          })}

          {/* Layer 5: Elemen Tambahan Layout (QR Code Nextcloud & Teks Kustom) */}
          {elements.map((el, i) => {
            const isQr = el.type === "qrcode";
            const boxW = isQr
              ? Math.max(MIN_BOX_SIZE, Number(el.width) || Number(el.height) || 140)
              : Number(el.width) || 0;
            const boxH = isQr ? boxW : Number(el.height) || 0;

            const leftPct = ((Number(el.x) || 0) / cw) * 100;
            const topPct = ((Number(el.y) || 0) / ch) * 100;
            const widthPct = (boxW / cw) * 100;
            const heightPct = (boxH / ch) * 100;
            const isSelected =
              selectedItem?.kind === "element" && selectedItem.index === i;

            const scaledRadius = Math.max(
              0,
              Math.round((Number(el.borderRadius) || 0) * scale)
            );
            const scaledPadding = Math.max(
              0,
              Math.round((Number(el.padding) || 0) * scale)
            );

            return (
              <div
                key={el.id || `el-${i}`}
                className={`admin-artboard-element ${
                  isQr ? "is-qr" : "is-text"
                } ${isSelected ? "is-selected" : ""}`}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                  zIndex: isSelected ? 35 : 25 + i,
                }}
                onPointerDown={(e) => startInteraction(e, "element", i, "move")}
              >
                {isQr ? (
                  <div
                    className="admin-artboard-qr-box"
                    style={{
                      background: el.transparentBg
                        ? "transparent"
                        : el.bgColor || "#FFFFFF",
                      padding: scaledPadding,
                      borderRadius: scaledRadius,
                    }}
                  >
                    <div className="admin-artboard-qr-inner">
                      <SampleQrSvg fgColor={el.fgColor || "#13151F"} />
                    </div>
                  </div>
                ) : (
                  <div
                    className="admin-artboard-text-box"
                    style={{
                      background: el.bgColor || "transparent",
                      borderRadius: scaledRadius,
                      color: el.color || "#13151F",
                      fontFamily: getFontCssStack(el.fontFamily),
                      fontSize: Math.max(
                        7,
                        (Number(el.fontSize) || 32) * scale
                      ),
                      fontWeight: el.fontWeight || "700",
                      fontStyle: el.fontStyle === "italic" ? "italic" : "normal",
                      letterSpacing: `${(Number(el.letterSpacing) || 0) * scale}px`,
                      lineHeight: Number(el.lineHeight) || 1.2,
                      paddingInline: el.bgColor
                        ? Math.max(
                            2,
                            Math.round((Number(el.fontSize) || 32) * 0.35 * scale)
                          )
                        : 2,
                    }}
                  >
                    <span
                      className="admin-artboard-text-inner"
                      style={{ textAlign: el.textAlign || "center" }}
                    >
                      {resolveElementText(el.text, { boothName })}
                    </span>
                  </div>
                )}

                {isSelected &&
                  RESIZE_HANDLES.map((h) => (
                    <span
                      key={h.id}
                      className={`admin-resize-handle is-${h.id}`}
                      style={{ cursor: h.cursor }}
                      onPointerDown={(e) =>
                        startInteraction(e, "element", i, "resize", h.id)
                      }
                      aria-label={`Ubah ukuran ${h.id}`}
                    />
                  ))}
              </div>
            );
          })}
        </div>

        {/* Info dimensi + tombol bantu cepat */}
        <div className="admin-artboard-foot">
          <span className="admin-canvas-meta">
            {cw} × {ch} px · {slots.length} slot
            {elements.length > 0 ? ` · ${elements.length} elemen` : ""}
          </span>
          <div className="admin-artboard-foot-actions">
            <label
              className="admin-snap-switch"
              title="Aktifkan agar kotak otomatis menempel sejajar dengan sisi dan titik tengah elemen lain"
            >
              <input
                type="checkbox"
                role="switch"
                checked={snapToElements}
                onChange={(e) => setSnapToElements(e.target.checked)}
                className="admin-snap-switch-input"
              />
              <span className="admin-snap-switch-track" aria-hidden="true">
                <span className="admin-snap-switch-thumb" />
              </span>
              <span className="admin-snap-switch-label">Snap antar elemen</span>
            </label>
            {hasOverlay && (
              <button
                type="button"
                className="admin-btn-ghost admin-btn-sm"
                style={{ minHeight: 28, padding: "0 8px", fontSize: 12 }}
                onClick={() => setDimOverlay((v) => !v)}
              >
                {dimOverlay ? "Overlay 100%" : "Transparankan Overlay"}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bar cepat untuk slot atau elemen yang sedang dipilih */}
      {activeBox ? (
        <div className="admin-align-bar">
          <div className="admin-align-info tabular-nums">
            <strong>
              {activeLabel}
              {activeIsQr ? " (1:1)" : ""}
            </strong>
            <span>
              X {Math.round(activeBox.x)} · Y {Math.round(activeBox.y)} ·{" "}
              {Math.round(activeBox.width)}×
              {Math.round(activeIsQr ? activeBox.width : activeBox.height)}
            </span>
          </div>
          <div className="admin-align-actions">
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => centerSelectedBox("x")}
              title="Pusatkan ke tengah horizontal"
            >
              Tengah X
            </button>
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => centerSelectedBox("y")}
              title="Pusatkan ke tengah vertikal"
            >
              Tengah Y
            </button>
          </div>
        </div>
      ) : (
        <p className="admin-panel-desc" style={{ margin: 0 }}>
          Seret kotak foto, QR (rasio tetap 1:1), atau teks untuk memindahkan,
          tarik titik sudut/sisi untuk ubah ukuran, atau gunakan tombol panah
          (Shift+Panah 10px) untuk geser presisi. Tahan Alt untuk geser bebas
          tanpa snap.
        </p>
      )}
    </div>
  );
}
