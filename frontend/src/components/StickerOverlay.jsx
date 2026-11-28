import React, { useEffect, useRef, useState } from "react";
import { renderComposition } from "../utils/compositor.js";
import BoothTopbar from "./BoothTopbar.jsx";
import { IconMinus, IconPlus, IconRotate, IconTrash } from "./BoothIcons.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("StickerOverlay");

/**
 * StickerOverlay
 * Layar dekorasi stiker dengan koordinat presisi 1:1 (tanpa pillarbox),
 * mendukung pinch-to-zoom 2 jari, drag mouse/sentuh, scroll zoom, resize handle, dan putar.
 */
export default function StickerOverlay({
  layout,
  background,
  photos,
  onConfirm,
  onBack,
}) {
  const containerRef = useRef(null);
  const baseCanvasRef = useRef(null);

  const [stickersList, setStickersList] = useState([]);
  const [placedStickers, setPlacedStickers] = useState([]);
  const [selectedUid, setSelectedUid] = useState(null);
  const [baseReady, setBaseReady] = useState(false);

  useEffect(() => {
    const startMs = Date.now();
    log.debug("Fetching /api/stickers");
    fetch("/api/stickers")
      .then(async (res) => {
        if (!res.ok) return null;
        const text = await res.text();
        return text.trim() ? JSON.parse(text) : null;
      })
      .then((data) => {
        if (Array.isArray(data)) {
          log.info("Loaded stickers catalog", {
            count: data.length,
            durationMs: Date.now() - startMs,
          });
          setStickersList(data);
        }
      })
      .catch((err) => {
        log.warn("Failed loading stickers catalog", { error: err?.message });
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function render() {
      if (!baseCanvasRef.current || !layout) return;
      await renderComposition(baseCanvasRef.current, layout, background, photos);
      if (!cancelled) setBaseReady(true);
    }
    render();
    return () => {
      cancelled = true;
    };
  }, [layout, background, photos]);

  const addSticker = (sticker) => {
    const uid = `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const defaultWidth = Math.round((layout?.canvasWidth || 1200) * 0.22);
    const aspect = sticker.aspectRatio || 1;
    const defaultHeight = Math.round(defaultWidth / aspect);

    setPlacedStickers((prev) => [
      ...prev,
      {
        uid,
        src: sticker.src,
        x: (layout?.canvasWidth || 1200) / 2,
        y: (layout?.canvasHeight || 1800) / 2,
        width: defaultWidth,
        height: defaultHeight,
        scale: 1,
        rotation: 0,
      },
    ]);
    setSelectedUid(uid);
  };

  const selectedSticker = placedStickers.find((s) => s.uid === selectedUid);

  const updateSelected = (patch) => {
    if (!selectedUid) return;
    setPlacedStickers((prev) =>
      prev.map((p) => (p.uid === selectedUid ? { ...p, ...patch } : p))
    );
  };

  const adjustScale = (delta) => {
    if (!selectedSticker) return;
    const next = Math.min(Math.max((selectedSticker.scale || 1) + delta, 0.25), 3.0);
    updateSelected({ scale: next });
  };

  const rotateSticker = (deg) => {
    if (!selectedSticker) return;
    updateSelected({ rotation: ((selectedSticker.rotation || 0) + deg) % 360 });
  };

  const removeSelected = () => {
    if (!selectedUid) return;
    setPlacedStickers((prev) => prev.filter((p) => p.uid !== selectedUid));
    setSelectedUid(null);
  };

  const handleConfirm = () => {
    onConfirm(placedStickers);
  };

  return (
    <div className="booth-screen">
      <BoothTopbar
        currentStep={5}
        onBack={onBack}
        hideBackgroundStep={Boolean(
          layout?.frameOverlayUrl && layout?.useBackground === false
        )}
      />

      <main className="booth-stage">
        <div>
          <h1 className="booth-heading" style={styles.title}>
            Tempel stiker seru
          </h1>
          <p className="booth-subcopy">
            Ketuk stiker untuk menempel, lalu geser, cubit dua jari, atau tarik sudutnya.
          </p>
        </div>

        <div className="booth-workspace-split">
          {/* Left: Precision Fit-Content Canvas Stage */}
          <section style={styles.canvasPanel}>
            <div style={styles.canvasOuterCenter}>
              <div
                ref={containerRef}
                style={{
                  ...styles.canvasWrap,
                  aspectRatio: `${layout.canvasWidth} / ${layout.canvasHeight}`,
                }}
                onPointerDown={(e) => {
                  if (
                    e.target === containerRef.current ||
                    e.target === baseCanvasRef.current
                  ) {
                    setSelectedUid(null);
                  }
                }}
              >
                <canvas ref={baseCanvasRef} style={styles.baseCanvas} />
                {!baseReady && (
                  <div style={styles.loadingHint}>Menyusun frame…</div>
                )}

                {baseReady &&
                  placedStickers.map((s) => (
                    <DraggableSticker
                      key={s.uid}
                      sticker={s}
                      containerRef={containerRef}
                      canvasWidth={layout.canvasWidth}
                      canvasHeight={layout.canvasHeight}
                      selected={selectedUid === s.uid}
                      onSelect={() => setSelectedUid(s.uid)}
                      onChange={(next) =>
                        setPlacedStickers((prev) =>
                          prev.map((p) => (p.uid === s.uid ? { ...p, ...next } : p))
                        )
                      }
                    />
                  ))}
              </div>
            </div>
          </section>

          {/* Right: Sticker Controls, Palette, and Confirm CTA */}
          <section style={styles.controlsCol}>
            {/* Selected Sticker Toolbar */}
            <div style={styles.toolbarPanel}>
              {selectedSticker ? (
                <>
                  <span style={styles.toolbarTitle}>Atur stiker terpilih</span>
                  <div style={styles.toolButtonRow}>
                    <button
                      type="button"
                      className="booth-btn-secondary"
                      style={styles.toolBtn}
                      onClick={() => adjustScale(-0.15)}
                    >
                      <IconMinus size={15} />
                      <span>Kecilkan</span>
                    </button>
                    <button
                      type="button"
                      className="booth-btn-secondary"
                      style={styles.toolBtn}
                      onClick={() => adjustScale(0.15)}
                    >
                      <IconPlus size={15} />
                      <span>Besarkan</span>
                    </button>
                    <button
                      type="button"
                      className="booth-btn-secondary"
                      style={styles.toolBtn}
                      onClick={() => rotateSticker(45)}
                    >
                      <IconRotate size={15} />
                      <span>Putar</span>
                    </button>
                    <button
                      type="button"
                      className="booth-btn-danger"
                      onClick={removeSelected}
                    >
                      <IconTrash size={15} />
                      <span>Hapus</span>
                    </button>
                  </div>
                </>
              ) : (
                <p style={styles.toolbarHint}>
                  {placedStickers.length > 0
                    ? "Ketuk stiker di atas foto untuk mengubah ukuran, memutar, atau menghapusnya."
                    : "Pilih stiker di bawah untuk mulai menghias, atau langsung simpan tanpa stiker."}
                </p>
              )}
            </div>

            {/* Sticker Palette */}
            <div style={styles.palettePanel}>
              <div style={styles.paletteHeader}>
                <span style={styles.toolbarTitle}>Koleksi stiker</span>
                <span style={styles.countText} className="tabular-nums">
                  {placedStickers.length} terpasang
                </span>
              </div>
              <div style={styles.stickerGrid}>
                {stickersList.map((sticker) => (
                  <button
                    key={sticker.id}
                    type="button"
                    style={styles.stickerTile}
                    onClick={() => addSticker(sticker)}
                    title={sticker.name}
                    className="card-interactive"
                  >
                    <img
                      src={sticker.src}
                      alt={sticker.name}
                      style={styles.stickerThumb}
                    />
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="booth-btn-primary"
              style={{ width: "100%" }}
              onClick={handleConfirm}
            >
              Simpan hasilnya
            </button>
          </section>
        </div>
      </main>
    </div>
  );
}

/**
 * DraggableSticker — Mempertahankan kalibrasi koordinat sub-piksel 1:1.
 */
function DraggableSticker({
  sticker,
  containerRef,
  canvasWidth,
  canvasHeight,
  selected,
  onSelect,
  onChange,
}) {
  const elRef = useRef(null);
  const dragState = useRef(null);
  const pinchState = useRef(null);

  const getContainerRect = () => containerRef.current.getBoundingClientRect();

  const handleWheel = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    const nextScale = Math.min(Math.max((sticker.scale || 1) + delta, 0.2), 3.0);
    onChange({ scale: nextScale });
  };

  const handleTouchStart = (e) => {
    e.stopPropagation();
    onSelect();

    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      pinchState.current = {
        startDist: dist,
        startScale: sticker.scale || 1,
      };
      dragState.current = null;
    } else if (e.touches.length === 1) {
      const touch = e.touches[0];
      const rect = getContainerRect();
      const px = ((touch.clientX - rect.left) / rect.width) * canvasWidth;
      const py = ((touch.clientY - rect.top) / rect.height) * canvasHeight;
      dragState.current = {
        offsetX: sticker.x - px,
        offsetY: sticker.y - py,
      };
      pinchState.current = null;
    }
  };

  const handleTouchMove = (e) => {
    e.stopPropagation();
    const rect = getContainerRect();

    if (e.touches.length === 2 && pinchState.current) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
      const ratio = dist / (pinchState.current.startDist || 1);
      const nextScale = Math.min(
        Math.max(pinchState.current.startScale * ratio, 0.2),
        3.0
      );
      onChange({ scale: nextScale });
      return;
    }

    if (e.touches.length === 1 && dragState.current) {
      const touch = e.touches[0];
      const px = ((touch.clientX - rect.left) / rect.width) * canvasWidth;
      const py = ((touch.clientY - rect.top) / rect.height) * canvasHeight;
      onChange({
        x: px + dragState.current.offsetX,
        y: py + dragState.current.offsetY,
      });
    }
  };

  const handleTouchEnd = () => {
    dragState.current = null;
    pinchState.current = null;
  };

  const handleMouseDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelect();

    const rect = getContainerRect();
    const px = ((e.clientX - rect.left) / rect.width) * canvasWidth;
    const py = ((e.clientY - rect.top) / rect.height) * canvasHeight;
    const offsetX = sticker.x - px;
    const offsetY = sticker.y - py;

    const onMouseMove = (moveEvent) => {
      const r = getContainerRect();
      const nx = ((moveEvent.clientX - r.left) / r.width) * canvasWidth;
      const ny = ((moveEvent.clientY - r.top) / r.height) * canvasHeight;
      onChange({ x: nx + offsetX, y: ny + offsetY });
    };

    const onMouseUp = () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const handleResizeHandleDown = (e) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect();

    const startClientX = e.touches ? e.touches[0].clientX : e.clientX;
    const startScale = sticker.scale || 1;

    const onHandleMove = (moveEv) => {
      const curX = moveEv.touches ? moveEv.touches[0].clientX : moveEv.clientX;
      const deltaX = (curX - startClientX) * 0.015;
      const nextScale = Math.min(Math.max(startScale + deltaX, 0.2), 3.0);
      onChange({ scale: nextScale });
    };

    const onHandleUp = () => {
      window.removeEventListener("mousemove", onHandleMove);
      window.removeEventListener("mouseup", onHandleUp);
      window.removeEventListener("touchmove", onHandleMove);
      window.removeEventListener("touchend", onHandleUp);
    };

    window.addEventListener("mousemove", onHandleMove);
    window.addEventListener("mouseup", onHandleUp);
    window.addEventListener("touchmove", onHandleMove, { passive: false });
    window.addEventListener("touchend", onHandleUp);
  };

  const baseW = sticker.width || Math.round(canvasWidth * 0.22);
  const baseH = sticker.height || baseW;
  const renderW = baseW * (sticker.scale || 1);
  const renderH = baseH * (sticker.scale || 1);

  return (
    <div
      ref={elRef}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onWheel={handleWheel}
      style={{
        position: "absolute",
        left: `${(sticker.x / canvasWidth) * 100}%`,
        top: `${(sticker.y / canvasHeight) * 100}%`,
        width: `${(renderW / canvasWidth) * 100}%`,
        height: `${(renderH / canvasHeight) * 100}%`,
        transform: `translate(-50%, -50%) rotate(${sticker.rotation || 0}deg)`,
        touchAction: "none",
        cursor: "grab",
        outline: selected ? "2.5px dashed #FF5D8F" : "none",
        outlineOffset: 4,
        borderRadius: 8,
        userSelect: "none",
      }}
    >
      <img
        src={sticker.src}
        alt=""
        draggable={false}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          pointerEvents: "none",
          userSelect: "none",
          display: "block",
        }}
      />

      {selected && (
        <div
          onMouseDown={handleResizeHandleDown}
          onTouchStart={handleResizeHandleDown}
          title="Tarik untuk ubah ukuran"
          style={{
            position: "absolute",
            right: -10,
            bottom: -10,
            width: 26,
            height: 26,
            borderRadius: "50%",
            background: "#FF5D8F",
            border: "2.5px solid #F7F8FA",
            color: "#FFFFFF",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 12,
            cursor: "nwse-resize",
            boxShadow: "0 3px 10px rgba(0, 0, 0, 0.4)",
            zIndex: 5,
            touchAction: "none",
          }}
        >
          ⤢
        </div>
      )}
    </div>
  );
}

const styles = {
  title: {
    fontSize: "clamp(26px, 4vw, 34px)",
  },
  canvasPanel: {
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 18,
    padding: 18,
  },
  canvasOuterCenter: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    width: "100%",
  },
  canvasWrap: {
    position: "relative",
    width: "auto",
    height: "auto",
    maxWidth: "100%",
    maxHeight: "60vh",
    background: "#0C0E16",
    borderRadius: 8,
    overflow: "hidden",
    touchAction: "none",
    boxShadow: "0 14px 36px rgba(0, 0, 0, 0.5)",
    lineHeight: 0,
  },
  baseCanvas: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "60vh",
    width: "auto",
    height: "auto",
  },
  loadingHint: {
    position: "absolute",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: 13,
    color: "var(--booth-muted)",
  },
  controlsCol: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  toolbarPanel: {
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 16,
    padding: 16,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  toolbarTitle: {
    fontFamily: "var(--font-display)",
    fontSize: 16,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
  toolbarHint: {
    margin: 0,
    fontSize: 13,
    color: "var(--booth-muted)",
    lineHeight: 1.5,
  },
  toolButtonRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
  },
  toolBtn: {
    minHeight: 42,
    padding: "8px 12px",
    fontSize: 13,
  },
  palettePanel: {
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 16,
    padding: 16,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  paletteHeader: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
  },
  countText: {
    fontSize: 13,
    color: "var(--booth-muted)",
  },
  stickerGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(66px, 1fr))",
    gap: 10,
    maxHeight: 240,
    overflowY: "auto",
  },
  stickerTile: {
    aspectRatio: "1 / 1",
    borderRadius: 12,
    border: "1px solid var(--booth-border-strong)",
    background: "rgba(247, 248, 250, 0.08)",
    padding: 8,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  stickerThumb: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    display: "block",
  },
};
