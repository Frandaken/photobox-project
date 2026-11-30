import React, { useEffect, useRef, useState } from "react";
import { getFontCssStack } from "../utils/layoutElements.js";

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
  selectedItem,
  onSelectItem,
  onChangeSlot,
  onChangeElement,
  onCommit,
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
    onSelectItem({ kind, index: idx });

    const rect = board.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    e.currentTarget.setPointerCapture?.(e.pointerId);

    interactionRef.current = {
      pointerId: e.pointerId,
      kind,
      idx,
      mode,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      pxPerCanvasX: rect.width / cw,
      pxPerCanvasY: rect.height / ch,
      startBox: {
        ...item,
        x: Number(item.x) || 0,
        y: Number(item.y) || 0,
        width: Math.max(MIN_BOX_SIZE, Number(item.width) || 160),
        height: Math.max(MIN_BOX_SIZE, Number(item.height) || 80),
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

    let snappedV = false;
    let snappedH = false;

    const { startBox, mode, handle } = state;
    let nextX = startBox.x;
    let nextY = startBox.y;
    let nextW = startBox.width;
    let nextH = startBox.height;

    if (mode === "move") {
      nextX = Math.round(startBox.x + dx);
      nextY = Math.round(startBox.y + dy);

      const centerX = nextX + nextW / 2;
      if (!disableSnap && Math.abs(centerX - cw / 2) <= snapTolX) {
        nextX = Math.round(cw / 2 - nextW / 2);
        snappedV = true;
      }

      const centerY = nextY + nextH / 2;
      if (!disableSnap && Math.abs(centerY - ch / 2) <= snapTolY) {
        nextY = Math.round(ch / 2 - nextH / 2);
        snappedH = true;
      }

      nextX = Math.max(-nextW + 40, Math.min(cw - 40, nextX));
      nextY = Math.max(-nextH + 40, Math.min(ch - 40, nextY));
    } else if (mode === "resize" && handle) {
      let left = startBox.x;
      let top = startBox.y;
      let right = startBox.x + startBox.width;
      let bottom = startBox.y + startBox.height;

      const hasW = handle.includes("w");
      const hasE = handle.includes("e");
      const hasN = handle.includes("n");
      const hasS = handle.includes("s");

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
        if (Math.abs(curCenterX - cw / 2) <= snapTolX) {
          if (hasE && cw - left - left >= MIN_BOX_SIZE) {
            right = Math.round(cw - left);
            snappedV = true;
          } else if (hasW && right - (cw - right) >= MIN_BOX_SIZE) {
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

      if (!disableSnap && (hasN || hasS)) {
        const curCenterY = (top + bottom) / 2;
        if (Math.abs(curCenterY - ch / 2) <= snapTolY) {
          if (hasS && ch - top - top >= MIN_BOX_SIZE) {
            bottom = Math.round(ch - top);
            snappedH = true;
          } else if (hasN && bottom - (ch - bottom) >= MIN_BOX_SIZE) {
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
      nextW = Math.max(MIN_BOX_SIZE, right - left);
      nextH = Math.max(MIN_BOX_SIZE, bottom - top);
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
    setSnapGuides({ v: false, h: false });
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

  const activeLabel = activeBox
    ? selectedItem.kind === "element"
      ? activeBox.label ||
        (activeBox.type === "qrcode" ? "QR Nextcloud" : `Teks ${selectedItem.index + 1}`)
      : activeBox.label || `Foto ${selectedItem.index + 1}`
    : null;

  const centerSelectedBox = (axis) => {
    if (!selectedItem || !activeBox) return;
    const w = Math.max(MIN_BOX_SIZE, Number(activeBox.width) || 160);
    const h = Math.max(MIN_BOX_SIZE, Number(activeBox.height) || 80);
    const updated = {
      ...activeBox,
      x: axis === "x" ? Math.round((cw - w) / 2) : Number(activeBox.x) || 0,
      y: axis === "y" ? Math.round((ch - h) / 2) : Number(activeBox.y) || 0,
    };
    if (selectedItem.kind === "element") {
      onChangeElement?.(selectedItem.index, updated, true);
    } else {
      onChangeSlot?.(selectedItem.index, updated, true);
    }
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
            const leftPct = ((Number(el.x) || 0) / cw) * 100;
            const topPct = ((Number(el.y) || 0) / ch) * 100;
            const widthPct = ((Number(el.width) || 0) / cw) * 100;
            const heightPct = ((Number(el.height) || 0) / ch) * 100;
            const isSelected =
              selectedItem?.kind === "element" && selectedItem.index === i;
            const isQr = el.type === "qrcode";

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
                      textAlign: el.textAlign || "center",
                      letterSpacing: `${(Number(el.letterSpacing) || 0) * scale}px`,
                      lineHeight: Number(el.lineHeight) || 1.2,
                      paddingInline: el.bgColor
                        ? Math.max(2, Math.round((Number(el.fontSize) || 32) * 0.35 * scale))
                        : 2,
                    }}
                  >
                    {el.text || ""}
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

      {/* Bar cepat untuk slot atau elemen yang sedang dipilih */}
      {activeBox ? (
        <div className="admin-align-bar">
          <div className="admin-align-info tabular-nums">
            <strong>{activeLabel}</strong>
            <span>
              X {Math.round(activeBox.x)} · Y {Math.round(activeBox.y)} ·{" "}
              {Math.round(activeBox.width)}×{Math.round(activeBox.height)}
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
          Seret kotak foto, QR, atau teks untuk memindahkan, tarik titik
          sudut/sisi untuk ubah ukuran. Otomatis menempel di garis tengah; tahan
          Alt untuk geser bebas.
        </p>
      )}
    </div>
  );
}
