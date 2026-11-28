import React, { useEffect, useRef, useState } from "react";

const MIN_SLOT_SIZE = 40;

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
 * Miniature proportional preview of ONLY a single layer (slot) inside the frame canvas.
 */
export function LayerMiniPreview({ layout, slot, isSelected = false }) {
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

  const leftPct = ((Number(slot?.x) || 0) / cw) * 100;
  const topPct = ((Number(slot?.y) || 0) / ch) * 100;
  const widthPct = ((Number(slot?.width) || 0) / cw) * 100;
  const heightPct = ((Number(slot?.height) || 0) / ch) * 100;

  return (
    <div className="admin-layer-thumb-well" aria-hidden="true">
      <div
        className={`admin-layer-thumb-frame ${isSelected ? "is-selected" : ""}`}
        style={{ width: boxW, height: boxH }}
      >
        <div
          className={`admin-layer-thumb-slot ${isSelected ? "is-selected" : ""}`}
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
 * slot foto di dalam pratinjau frame dengan snap magnetik ke tengah horizontal
 * dan tengah vertikal.
 */
export default function InteractiveFrameEditor({
  layout,
  selectedSlotIndex,
  onSelectSlot,
  onChangeSlot,
  onCommitSlots,
}) {
  const stageRef = useRef(null);
  const artboardRef = useRef(null);
  const interactionRef = useRef(null);

  const [stageWidth, setStageWidth] = useState(300);
  const [snapGuides, setSnapGuides] = useState({ v: false, h: false });
  const [isDragging, setIsDragging] = useState(false);
  const [dimOverlay, setDimOverlay] = useState(false);

  const cw = Math.max(100, Number(layout?.canvasWidth) || 1200);
  const ch = Math.max(100, Number(layout?.canvasHeight) || 1800);
  const slots = Array.isArray(layout?.slots) ? layout.slots : [];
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

  const startInteraction = (e, slotIdx, mode, handle = null) => {
    const slot = slots[slotIdx];
    const board = artboardRef.current;
    if (!slot || !board) return;

    e.stopPropagation();
    e.preventDefault();
    onSelectSlot(slotIdx);

    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);

    interactionRef.current = {
      pointerId: e.pointerId,
      slotIdx,
      mode,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      pxPerCanvasX: rect.width / cw,
      pxPerCanvasY: rect.height / ch,
      startSlot: {
        ...slot,
        x: Number(slot.x) || 0,
        y: Number(slot.y) || 0,
        width: Math.max(MIN_SLOT_SIZE, Number(slot.width) || 300),
        height: Math.max(MIN_SLOT_SIZE, Number(slot.height) || 300),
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

    let snappedV = false; // garis vertikal di tengah X (cw / 2)
    let snappedH = false; // garis horizontal di tengah Y (ch / 2)

    const { startSlot, mode, handle } = state;
    let nextX = startSlot.x;
    let nextY = startSlot.y;
    let nextW = startSlot.width;
    let nextH = startSlot.height;

    if (mode === "move") {
      nextX = Math.round(startSlot.x + dx);
      nextY = Math.round(startSlot.y + dy);

      // Snap magnetik ke pusat horizontal (tengah sumbu X -> garis vertikal)
      const centerX = nextX + nextW / 2;
      if (!disableSnap && Math.abs(centerX - cw / 2) <= snapTolX) {
        nextX = Math.round(cw / 2 - nextW / 2);
        snappedV = true;
      }

      // Snap magnetik ke pusat vertikal (tengah sumbu Y -> garis horizontal)
      const centerY = nextY + nextH / 2;
      if (!disableSnap && Math.abs(centerY - ch / 2) <= snapTolY) {
        nextY = Math.round(ch / 2 - nextH / 2);
        snappedH = true;
      }

      // Jaga agar slot tetap mudah dijangkau di area kanvas
      nextX = Math.max(-nextW + 40, Math.min(cw - 40, nextX));
      nextY = Math.max(-nextH + 40, Math.min(ch - 40, nextY));
    } else if (mode === "resize" && handle) {
      let left = startSlot.x;
      let top = startSlot.y;
      let right = startSlot.x + startSlot.width;
      let bottom = startSlot.y + startSlot.height;

      const hasW = handle.includes("w");
      const hasE = handle.includes("e");
      const hasN = handle.includes("n");
      const hasS = handle.includes("s");

      if (hasW) {
        left = Math.min(right - MIN_SLOT_SIZE, Math.round(startSlot.x + dx));
      }
      if (hasE) {
        right = Math.max(
          left + MIN_SLOT_SIZE,
          Math.round(startSlot.x + startSlot.width + dx)
        );
      }
      if (hasN) {
        top = Math.min(bottom - MIN_SLOT_SIZE, Math.round(startSlot.y + dy));
      }
      if (hasS) {
        bottom = Math.max(
          top + MIN_SLOT_SIZE,
          Math.round(startSlot.y + startSlot.height + dy)
        );
      }

      // Snap pusat atau tepi saat resize ke tengah X
      if (!disableSnap && (hasW || hasE)) {
        const curCenterX = (left + right) / 2;
        if (Math.abs(curCenterX - cw / 2) <= snapTolX) {
          if (hasE && cw - left - left >= MIN_SLOT_SIZE) {
            right = Math.round(cw - left);
            snappedV = true;
          } else if (hasW && right - (cw - right) >= MIN_SLOT_SIZE) {
            left = Math.round(cw - right);
            snappedV = true;
          }
        } else if (hasE && Math.abs(right - cw / 2) <= snapTolX) {
          right = Math.round(cw / 2);
          snappedV = true;
        } else if (hasW && Math.abs(left - cw / 2) <= snapTolX) {
          left = Math.round(cw / 2);
          snappedV = true;
        }
      }

      // Snap pusat atau tepi saat resize ke tengah Y
      if (!disableSnap && (hasN || hasS)) {
        const curCenterY = (top + bottom) / 2;
        if (Math.abs(curCenterY - ch / 2) <= snapTolY) {
          if (hasS && ch - top - top >= MIN_SLOT_SIZE) {
            bottom = Math.round(ch - top);
            snappedH = true;
          } else if (hasN && bottom - (ch - bottom) >= MIN_SLOT_SIZE) {
            top = Math.round(ch - bottom);
            snappedH = true;
          }
        } else if (hasS && Math.abs(bottom - ch / 2) <= snapTolY) {
          bottom = Math.round(ch / 2);
          snappedH = true;
        } else if (hasN && Math.abs(top - ch / 2) <= snapTolY) {
          top = Math.round(ch / 2);
          snappedH = true;
        }
      }

      nextX = left;
      nextY = top;
      nextW = Math.max(MIN_SLOT_SIZE, right - left);
      nextH = Math.max(MIN_SLOT_SIZE, bottom - top);
    }

    state.moved = true;
    setSnapGuides({ v: snappedV, h: snappedH });
    onChangeSlot(state.slotIdx, {
      ...startSlot,
      x: nextX,
      y: nextY,
      width: nextW,
      height: nextH,
    });
  };

  const endInteraction = (e) => {
    const state = interactionRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    const didMove = state.moved;
    interactionRef.current = null;
    setIsDragging(false);
    setSnapGuides({ v: false, h: false });
    if (didMove) {
      onCommitSlots();
    }
  };

  const activeSlot =
    selectedSlotIndex !== null && slots[selectedSlotIndex]
      ? slots[selectedSlotIndex]
      : null;

  const centerSelectedSlot = (axis) => {
    if (selectedSlotIndex === null || !activeSlot) return;
    const w = Math.max(MIN_SLOT_SIZE, Number(activeSlot.width) || 300);
    const h = Math.max(MIN_SLOT_SIZE, Number(activeSlot.height) || 300);
    const updated = {
      ...activeSlot,
      x: axis === "x" ? Math.round((cw - w) / 2) : Number(activeSlot.x) || 0,
      y: axis === "y" ? Math.round((ch - h) / 2) : Number(activeSlot.y) || 0,
    };
    onChangeSlot(selectedSlotIndex, updated, true);
  };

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
          onPointerDown={() => onSelectSlot(null)}
        >
          {/* Layer 1: Isi slot foto (berada di bawah overlay seperti hasil cetak asli) */}
          {slots.map((slot, i) => {
            const leftPct = ((Number(slot.x) || 0) / cw) * 100;
            const topPct = ((Number(slot.y) || 0) / ch) * 100;
            const widthPct = ((Number(slot.width) || 0) / cw) * 100;
            const heightPct = ((Number(slot.height) || 0) / ch) * 100;
            const isSelected = i === selectedSlotIndex;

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

          {/* Layer 2: Gambar Overlay PNG/JPG (non-interaktif agar handle tetap mudah ditarik) */}
          {hasOverlay && (
            <img
              src={layout.frameOverlayUrl}
              alt="Overlay Frame"
              draggable={false}
              className="admin-artboard-overlay"
              style={{ opacity: dimOverlay ? 0.45 : 1 }}
            />
          )}

          {/* Layer 3: Garis Snap Tengah Vertikal & Horizontal */}
          {snapGuides.v && (
            <div className="admin-snap-guide-v" aria-hidden="true">
              <span className="admin-snap-tag">Tengah X</span>
            </div>
          )}
          {snapGuides.h && (
            <div className="admin-snap-guide-h" aria-hidden="true">
              <span className="admin-snap-tag">Tengah Y</span>
            </div>
          )}

          {/* Layer 4: Kotak Interaktif (Drag & 8 Resize Handle) di atas overlay */}
          {slots.map((slot, i) => {
            const leftPct = ((Number(slot.x) || 0) / cw) * 100;
            const topPct = ((Number(slot.y) || 0) / ch) * 100;
            const widthPct = ((Number(slot.width) || 0) / cw) * 100;
            const heightPct = ((Number(slot.height) || 0) / ch) * 100;
            const isSelected = i === selectedSlotIndex;

            return (
              <div
                key={`ctrl-${i}`}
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
                onPointerDown={(e) => startInteraction(e, i, "move")}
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
                        startInteraction(e, i, "resize", h.id)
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
          </span>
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

      {/* Bar cepat untuk slot yang sedang dipilih */}
      {activeSlot ? (
        <div className="admin-align-bar">
          <div className="admin-align-info tabular-nums">
            <strong>{activeSlot.label || `Foto ${selectedSlotIndex + 1}`}</strong>
            <span>
              X {activeSlot.x} · Y {activeSlot.y} · {activeSlot.width}×
              {activeSlot.height}
            </span>
          </div>
          <div className="admin-align-actions">
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => centerSelectedSlot("x")}
              title="Pusatkan slot ke tengah horizontal"
            >
              Tengah X
            </button>
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => centerSelectedSlot("y")}
              title="Pusatkan slot ke tengah vertikal"
            >
              Tengah Y
            </button>
          </div>
        </div>
      ) : (
        <p className="admin-panel-desc" style={{ margin: 0 }}>
          Seret kotak foto untuk memindahkan, tarik titik sudut/sisi untuk ubah
          ukuran. Otomatis menempel (snap) di garis tengah; tahan Alt untuk
          geser bebas.
        </p>
      )}
    </div>
  );
}
