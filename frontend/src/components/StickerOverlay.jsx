import React, { useCallback, useEffect, useRef, useState } from "react";
import { renderComposition } from "../utils/compositor.js";
import BoothTopbar from "./BoothTopbar.jsx";
import { IconMinus, IconPlus, IconRotate, IconTrash } from "./BoothIcons.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("StickerOverlay");
const PALETTE_DRAG_THRESHOLD_PX = 8;

/**
 * Menjaga agar seluruh bounding box stiker (termasuk saat diperbesar atau diputar)
 * selalu berada di dalam batas kanvas [0..canvasW] x [0..canvasH].
 */
function clampStickerToCanvas(sticker, canvasW, canvasH) {
  const safeCanvasW = Math.max(100, Number(canvasW) || 1200);
  const safeCanvasH = Math.max(100, Number(canvasH) || 1800);
  const baseW = Math.max(
    10,
    Number(sticker.width) || Math.round(safeCanvasW * 0.22)
  );
  const baseH = Math.max(10, Number(sticker.height) || baseW);
  const rotation = Number(sticker.rotation) || 0;

  const rad = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));

  const unitRotW = baseW * cos + baseH * sin;
  const unitRotH = baseW * sin + baseH * cos;
  const maxScaleW = unitRotW > 0 ? safeCanvasW / unitRotW : 3.5;
  const maxScaleH = unitRotH > 0 ? safeCanvasH / unitRotH : 3.5;
  const maxAllowedScale = Math.max(0.2, Math.min(3.5, maxScaleW, maxScaleH));

  const scale = Math.min(
    Math.max(Number(sticker.scale) || 1, 0.2),
    maxAllowedScale
  );

  const halfBoxW = (unitRotW * scale) / 2;
  const halfBoxH = (unitRotH * scale) / 2;

  const minX = Math.min(halfBoxW, safeCanvasW / 2);
  const maxX = Math.max(safeCanvasW - halfBoxW, safeCanvasW / 2);
  const minY = Math.min(halfBoxH, safeCanvasH / 2);
  const maxY = Math.max(safeCanvasH - halfBoxH, safeCanvasH / 2);

  const x = Math.min(
    Math.max(Number.isFinite(sticker.x) ? sticker.x : safeCanvasW / 2, minX),
    maxX
  );
  const y = Math.min(
    Math.max(Number.isFinite(sticker.y) ? sticker.y : safeCanvasH / 2, minY),
    maxY
  );

  return {
    ...sticker,
    x,
    y,
    scale,
    rotation,
  };
}

/**
 * StickerOverlay
 * Layar dekorasi stiker dengan koordinat presisi 1:1 (tanpa pillarbox),
 * mendukung pinch-to-zoom 2 jari, drag mouse/sentuh, scroll zoom, resize handle, dan putar.
 */
export default function StickerOverlay({
  layout,
  background,
  photos,
  boothName = "Photobox",
  onConfirm,
  onBack,
}) {
  const canvasPanelRef = useRef(null);
  const containerRef = useRef(null);
  const baseCanvasRef = useRef(null);

  const [stickersList, setStickersList] = useState([]);
  const [placedStickers, setPlacedStickers] = useState([]);
  const [selectedUid, setSelectedUid] = useState(null);
  const [baseReady, setBaseReady] = useState(false);
  const [paletteDrag, setPaletteDrag] = useState(null);

  const placedStickersRef = useRef(placedStickers);
  const selectedUidRef = useRef(selectedUid);
  const activePointersRef = useRef(new Map());
  const gestureRef = useRef(null);
  const pendingPaletteDragRef = useRef(null);
  const paletteDragRef = useRef(null);
  const suppressPaletteClickRef = useRef(false);

  placedStickersRef.current = placedStickers;
  selectedUidRef.current = selectedUid;
  paletteDragRef.current = paletteDrag;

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
      await renderComposition(baseCanvasRef.current, layout, background, photos, {
        qrPreview: true,
        boothName,
      });
      if (!cancelled) setBaseReady(true);
    }
    render();
    return () => {
      cancelled = true;
    };
  }, [layout, background, photos, boothName]);

  const updateStickerClamped = useCallback(
    (uid, patch) => {
      const canvasW = layout?.canvasWidth || 1200;
      const canvasH = layout?.canvasHeight || 1800;
      setPlacedStickers((prev) =>
        prev.map((p) =>
          p.uid === uid
            ? clampStickerToCanvas({ ...p, ...patch }, canvasW, canvasH)
            : p
        )
      );
    },
    [layout?.canvasWidth, layout?.canvasHeight]
  );

  const addSticker = useCallback(
    (sticker, customPos = null) => {
      const canvasW = layout?.canvasWidth || 1200;
      const canvasH = layout?.canvasHeight || 1800;
      const uid = `st-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const defaultWidth = Math.round(canvasW * 0.22);
      const aspect = sticker.aspectRatio || 1;
      const defaultHeight = Math.round(defaultWidth / aspect);

      const newSticker = clampStickerToCanvas(
        {
          uid,
          src: sticker.src,
          x:
            customPos && Number.isFinite(customPos.x)
              ? customPos.x
              : canvasW / 2,
          y:
            customPos && Number.isFinite(customPos.y)
              ? customPos.y
              : canvasH / 2,
          width: defaultWidth,
          height: defaultHeight,
          scale: 1,
          rotation: 0,
        },
        canvasW,
        canvasH
      );

      setPlacedStickers((prev) => [...prev, newSticker]);
      selectedUidRef.current = uid;
      setSelectedUid(uid);
    },
    [layout?.canvasWidth, layout?.canvasHeight]
  );

  // Drag & drop stiker langsung dari koleksi ke kanvas (mouse & touchscreen)
  const hitTestCanvasForDrop = useCallback(
    (clientX, clientY) => {
      const wrapEl = containerRef.current;
      const panelEl = canvasPanelRef.current;
      const canvasW = layout?.canvasWidth || 1200;
      const canvasH = layout?.canvasHeight || 1800;

      let isOverWrap = false;
      let isOverPanel = false;

      if (wrapEl) {
        const r = wrapEl.getBoundingClientRect();
        if (
          r.width > 0 &&
          r.height > 0 &&
          clientX >= r.left &&
          clientX <= r.right &&
          clientY >= r.top &&
          clientY <= r.bottom
        ) {
          isOverWrap = true;
        }
      }

      if (panelEl) {
        const pr = panelEl.getBoundingClientRect();
        if (
          clientX >= pr.left &&
          clientX <= pr.right &&
          clientY >= pr.top &&
          clientY <= pr.bottom
        ) {
          isOverPanel = true;
        }
      }

      const isOverCanvas = isOverWrap || isOverPanel;
      let canvasPos = null;
      if (isOverCanvas && wrapEl) {
        const r = wrapEl.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const rawX = ((clientX - r.left) / r.width) * canvasW;
          const rawY = ((clientY - r.top) / r.height) * canvasH;
          const padX = Math.round(canvasW * 0.06);
          const padY = Math.round(canvasH * 0.06);
          canvasPos = {
            x: Math.max(padX, Math.min(canvasW - padX, rawX)),
            y: Math.max(padY, Math.min(canvasH - padY, rawY)),
          };
        }
      }

      return { isOverCanvas, canvasPos };
    },
    [layout?.canvasWidth, layout?.canvasHeight]
  );

  const startPendingPaletteDrag = (e, sticker) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const wrapRect = containerRef.current?.getBoundingClientRect();
    const rawGhostW = wrapRect?.width ? wrapRect.width * 0.22 : 84;
    const ghostW = Math.round(Math.max(64, Math.min(136, rawGhostW)));
    const aspect = sticker.aspectRatio || 1;
    const ghostH = Math.round(ghostW / aspect);

    pendingPaletteDragRef.current = {
      pointerId: e.pointerId,
      sticker,
      startX: e.clientX,
      startY: e.clientY,
      ghostW,
      ghostH,
    };
  };

  useEffect(() => {
    const handlePalettePointerMove = (e) => {
      const pending = pendingPaletteDragRef.current;
      const active = paletteDragRef.current;
      if (!pending && !active) return;

      const pointerId = active ? active.pointerId : pending.pointerId;
      if (e.pointerId !== pointerId) return;

      if (!active && pending) {
        const dist = Math.hypot(
          e.clientX - pending.startX,
          e.clientY - pending.startY
        );
        if (dist < PALETTE_DRAG_THRESHOLD_PX) return;

        suppressPaletteClickRef.current = true;
        const { isOverCanvas } = hitTestCanvasForDrop(e.clientX, e.clientY);
        const nextDrag = {
          pointerId: pending.pointerId,
          sticker: pending.sticker,
          x: e.clientX,
          y: e.clientY,
          ghostW: pending.ghostW,
          ghostH: pending.ghostH,
          isOverCanvas,
        };
        paletteDragRef.current = nextDrag;
        setPaletteDrag(nextDrag);
        return;
      }

      if (active) {
        // Auto-scroll ringan saat menyeret stiker mendekati tepi atas/bawah layar HP
        const edgeMargin = 76;
        if (e.clientY < edgeMargin) {
          window.scrollBy(0, -14);
        } else if (e.clientY > window.innerHeight - edgeMargin) {
          window.scrollBy(0, 14);
        }

        const { isOverCanvas } = hitTestCanvasForDrop(e.clientX, e.clientY);
        const nextDrag = {
          ...active,
          x: e.clientX,
          y: e.clientY,
          isOverCanvas,
        };
        paletteDragRef.current = nextDrag;
        setPaletteDrag(nextDrag);
      }
    };

    const handlePalettePointerUp = (e) => {
      const pending = pendingPaletteDragRef.current;
      const active = paletteDragRef.current;

      if (pending && e.pointerId === pending.pointerId) {
        pendingPaletteDragRef.current = null;
      }

      if (!active || e.pointerId !== active.pointerId) return;

      const { isOverCanvas, canvasPos } = hitTestCanvasForDrop(
        e.clientX,
        e.clientY
      );
      if (isOverCanvas && canvasPos) {
        addSticker(active.sticker, canvasPos);
      }

      paletteDragRef.current = null;
      setPaletteDrag(null);
      setTimeout(() => {
        suppressPaletteClickRef.current = false;
      }, 60);
    };

    const handlePalettePointerCancel = () => {
      pendingPaletteDragRef.current = null;
      paletteDragRef.current = null;
      setPaletteDrag(null);
      suppressPaletteClickRef.current = false;
    };

    window.addEventListener("pointermove", handlePalettePointerMove, {
      passive: true,
    });
    window.addEventListener("pointerup", handlePalettePointerUp);
    window.addEventListener("pointercancel", handlePalettePointerCancel);

    return () => {
      window.removeEventListener("pointermove", handlePalettePointerMove);
      window.removeEventListener("pointerup", handlePalettePointerUp);
      window.removeEventListener("pointercancel", handlePalettePointerCancel);
    };
  }, [hitTestCanvasForDrop, addSticker]);

  const handlePaletteTileClick = (sticker) => {
    if (suppressPaletteClickRef.current) {
      suppressPaletteClickRef.current = false;
      return;
    }
    addSticker(sticker);
  };

  const selectedSticker = placedStickers.find((s) => s.uid === selectedUid);

  const updateSelected = (patch) => {
    if (!selectedUid) return;
    updateStickerClamped(selectedUid, patch);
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

  // Unified multi-touch (pinch-to-scale + two-finger rotate + pan) & single-pointer drag
  // Dipasang di seluruh area canvasPanel agar dua jari tetap terbaca walau berada di luar batas stiker.
  useEffect(() => {
    const panelEl = canvasPanelRef.current;
    if (!panelEl) return;

    const canvasW = layout?.canvasWidth || 1200;
    const canvasH = layout?.canvasHeight || 1800;

    const updateStickerByUid = (uid, patch) => {
      updateStickerClamped(uid, patch);
    };

    const startPinchFromPointers = (uid) => {
      const pointers = Array.from(activePointersRef.current.values());
      if (pointers.length < 2) return;
      const sticker = placedStickersRef.current.find((s) => s.uid === uid);
      if (!sticker) return;

      const [p1, p2] = pointers;
      const startDist = Math.max(
        10,
        Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY)
      );
      const startAngle =
        (Math.atan2(p2.clientY - p1.clientY, p2.clientX - p1.clientX) * 180) /
        Math.PI;

      gestureRef.current = {
        type: "pinch",
        uid,
        startDist,
        startAngle,
        startMidX: (p1.clientX + p2.clientX) / 2,
        startMidY: (p1.clientY + p2.clientY) / 2,
        startScale: sticker.scale || 1,
        startRotation: sticker.rotation || 0,
        startX: sticker.x,
        startY: sticker.y,
      };
    };

    const handlePointerDown = (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;

      // Abaikan jika menyentuh handle resize sudut (ditangani tersendiri)
      if (e.target?.closest?.('[data-sticker-handle="true"]')) return;

      const stickerEl = e.target?.closest?.("[data-sticker-uid]");
      const touchedUid = stickerEl?.getAttribute("data-sticker-uid") || null;

      activePointersRef.current.set(e.pointerId, {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
      });

      const pointerCount = activePointersRef.current.size;

      // 2+ jari aktif -> mulai pinch-to-scale + rotate + pan untuk stiker terpilih/tersentuh
      if (pointerCount >= 2) {
        const targetUid = selectedUidRef.current || touchedUid;
        if (targetUid) {
          if (selectedUidRef.current !== targetUid) {
            selectedUidRef.current = targetUid;
            setSelectedUid(targetUid);
          }
          startPinchFromPointers(targetUid);
        } else {
          gestureRef.current = { type: "pinchCooldown" };
        }
        return;
      }

      // 1 pointer aktif
      if (touchedUid) {
        selectedUidRef.current = touchedUid;
        setSelectedUid(touchedUid);

        const sticker = placedStickersRef.current.find(
          (s) => s.uid === touchedUid
        );
        const rect = containerRef.current?.getBoundingClientRect();
        if (sticker && rect && rect.width > 0 && rect.height > 0) {
          const px = ((e.clientX - rect.left) / rect.width) * canvasW;
          const py = ((e.clientY - rect.top) / rect.height) * canvasH;
          gestureRef.current = {
            type: "drag",
            pointerId: e.pointerId,
            uid: touchedUid,
            offsetX: sticker.x - px,
            offsetY: sticker.y - py,
          };
        }
      } else {
        // Sentuhan/klik di area kosong kanvas -> tunggu pointerup sebelum deselect
        // agar jari kedua untuk pinch tidak menyebabkan stiker ter-deselect
        gestureRef.current = {
          type: "emptyTap",
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
        };
      }
    };

    const handleWindowPointerMove = (e) => {
      if (!activePointersRef.current.has(e.pointerId)) return;

      activePointersRef.current.set(e.pointerId, {
        clientX: e.clientX,
        clientY: e.clientY,
        pointerType: e.pointerType,
      });

      const g = gestureRef.current;
      if (!g) return;

      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || !rect.width || !rect.height) return;

      if (g.type === "pinch" && activePointersRef.current.size >= 2) {
        const [p1, p2] = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(
          p2.clientX - p1.clientX,
          p2.clientY - p1.clientY
        );
        const angle =
          (Math.atan2(p2.clientY - p1.clientY, p2.clientX - p1.clientX) * 180) /
          Math.PI;
        const midX = (p1.clientX + p2.clientX) / 2;
        const midY = (p1.clientY + p2.clientY) / 2;

        const scaleRatio = dist / (g.startDist || 1);
        const nextScale = Math.min(Math.max(g.startScale * scaleRatio, 0.2), 3.5);
        const nextRotation = g.startRotation + (angle - g.startAngle);
        const dxCanvas = ((midX - g.startMidX) / rect.width) * canvasW;
        const dyCanvas = ((midY - g.startMidY) / rect.height) * canvasH;

        updateStickerByUid(g.uid, {
          scale: nextScale,
          rotation: nextRotation,
          x: g.startX + dxCanvas,
          y: g.startY + dyCanvas,
        });
      } else if (g.type === "drag" && g.pointerId === e.pointerId) {
        const nx = ((e.clientX - rect.left) / rect.width) * canvasW;
        const ny = ((e.clientY - rect.top) / rect.height) * canvasH;
        updateStickerByUid(g.uid, {
          x: nx + g.offsetX,
          y: ny + g.offsetY,
        });
      }
    };

    const handleWindowPointerEnd = (e) => {
      if (!activePointersRef.current.has(e.pointerId)) return;
      activePointersRef.current.delete(e.pointerId);

      const g = gestureRef.current;
      const remaining = activePointersRef.current.size;

      if (remaining >= 2 && g?.uid) {
        startPinchFromPointers(g.uid);
        return;
      }

      if (remaining === 1) {
        // Selesai pinch 2 jari -> tunggu jari terakhir diangkat tanpa loncat posisi
        gestureRef.current = { type: "pinchCooldown" };
        return;
      }

      // Semua jari/pointer sudah diangkat
      if (g?.type === "emptyTap" && g.pointerId === e.pointerId) {
        const moved = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
        if (moved < 10) {
          selectedUidRef.current = null;
          setSelectedUid(null);
        }
      }
      gestureRef.current = null;
    };

    // Cegah pinch-zoom bawaan browser / iOS Safari di atas area pratinjau stiker
    const preventNativePinch = (e) => {
      if (e.touches && e.touches.length >= 2) {
        e.preventDefault();
      } else if (gestureRef.current?.type === "drag" || gestureRef.current?.type === "pinch") {
        e.preventDefault();
      }
    };
    const preventSafariGesture = (e) => {
      e.preventDefault();
    };

    panelEl.addEventListener("pointerdown", handlePointerDown);
    panelEl.addEventListener("touchmove", preventNativePinch, { passive: false });
    panelEl.addEventListener("gesturestart", preventSafariGesture, { passive: false });
    panelEl.addEventListener("gesturechange", preventSafariGesture, { passive: false });
    window.addEventListener("pointermove", handleWindowPointerMove);
    window.addEventListener("pointerup", handleWindowPointerEnd);
    window.addEventListener("pointercancel", handleWindowPointerEnd);

    return () => {
      panelEl.removeEventListener("pointerdown", handlePointerDown);
      panelEl.removeEventListener("touchmove", preventNativePinch);
      panelEl.removeEventListener("gesturestart", preventSafariGesture);
      panelEl.removeEventListener("gesturechange", preventSafariGesture);
      window.removeEventListener("pointermove", handleWindowPointerMove);
      window.removeEventListener("pointerup", handleWindowPointerEnd);
      window.removeEventListener("pointercancel", handleWindowPointerEnd);
      activePointersRef.current.clear();
      gestureRef.current = null;
    };
  }, [layout?.canvasWidth, layout?.canvasHeight, updateStickerClamped]);

  const handleConfirm = () => {
    onConfirm(placedStickers);
  };

  return (
    <div
      className="booth-screen"
      style={
        paletteDrag ? { userSelect: "none", cursor: "grabbing" } : undefined
      }
    >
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
            Ketuk atau tarik stiker ke foto, lalu geser, cubit &amp; putar dua jari, atau tarik sudutnya.
          </p>
        </div>

        <div className="booth-workspace-split">
          {/* Left: Precision Fit-Content Canvas Stage */}
          <section
            ref={canvasPanelRef}
            style={{
              ...styles.canvasPanel,
              ...(paletteDrag ? styles.canvasPanelDropping : {}),
              ...(paletteDrag?.isOverCanvas ? styles.canvasPanelDropHover : {}),
            }}
          >
            <div style={styles.canvasOuterCenter}>
              <div
                ref={containerRef}
                style={{
                  ...styles.canvasWrap,
                  aspectRatio: `${layout.canvasWidth} / ${layout.canvasHeight}`,
                  ...(paletteDrag?.isOverCanvas ? styles.canvasWrapDropHover : {}),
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
                      onChange={(next) => updateStickerClamped(s.uid, next)}
                    />
                  ))}
              </div>
            </div>

            {paletteDrag && (
              <div style={styles.dropPrompt}>
                {paletteDrag.isOverCanvas
                  ? "Lepas untuk menempel stiker di posisi ini"
                  : "Tarik stiker ke atas foto untuk menempel"}
              </div>
            )}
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
                    : "Ketuk atau tarik stiker dari koleksi ke atas foto untuk mulai menghias, atau langsung simpan tanpa stiker."}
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
                {stickersList.map((sticker) => {
                  const isDraggingThis = paletteDrag?.sticker?.id === sticker.id;
                  return (
                    <button
                      key={sticker.id}
                      type="button"
                      style={{
                        ...styles.stickerTile,
                        ...(isDraggingThis ? styles.stickerTileDragging : {}),
                      }}
                      onPointerDown={(e) => startPendingPaletteDrag(e, sticker)}
                      onClick={() => handlePaletteTileClick(sticker)}
                      title={`Ketuk atau tarik ${sticker.name} ke foto`}
                      className="card-interactive"
                    >
                      <img
                        src={sticker.src}
                        alt={sticker.name}
                        draggable={false}
                        style={styles.stickerThumb}
                      />
                    </button>
                  );
                })}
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

      {/* Floating Ghost Preview saat menarik stiker dari koleksi */}
      {paletteDrag && (
        <div
          aria-hidden="true"
          style={{
            ...styles.dragGhost,
            width: paletteDrag.ghostW,
            height: paletteDrag.ghostH,
            transform: `translate3d(${
              paletteDrag.x - paletteDrag.ghostW / 2
            }px, ${paletteDrag.y - paletteDrag.ghostH / 2}px, 0) scale(${
              paletteDrag.isOverCanvas ? 1.02 : 0.92
            })`,
            opacity: paletteDrag.isOverCanvas ? 0.96 : 0.78,
          }}
        >
          <img
            src={paletteDrag.sticker.src}
            alt=""
            draggable={false}
            style={styles.dragGhostImg}
          />
        </div>
      )}
    </div>
  );
}

/**
 * DraggableSticker — Kalibrasi koordinat sub-piksel 1:1.
 * Drag & pinch-to-scale/rotate dua jari dikelola terpusat oleh canvasPanelRef;
 * komponen ini menangani wheel zoom desktop serta handle sudut (scale + rotate satu jari/mouse).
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
  const handleWheel = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    const nextScale = Math.min(Math.max((sticker.scale || 1) + delta, 0.2), 3.5);
    onChange({ scale: nextScale });
  };

  const handleCornerHandleDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect();

    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;

    const centerX = rect.left + (sticker.x / canvasWidth) * rect.width;
    const centerY = rect.top + (sticker.y / canvasHeight) * rect.height;

    const startDist = Math.max(
      12,
      Math.hypot(e.clientX - centerX, e.clientY - centerY)
    );
    const startAngle =
      (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI;
    const startScale = sticker.scale || 1;
    const startRotation = sticker.rotation || 0;
    const pointerId = e.pointerId;

    const onHandleMove = (moveEv) => {
      if (moveEv.pointerId !== pointerId) return;
      const curDist = Math.hypot(
        moveEv.clientX - centerX,
        moveEv.clientY - centerY
      );
      const curAngle =
        (Math.atan2(moveEv.clientY - centerY, moveEv.clientX - centerX) * 180) /
        Math.PI;

      const nextScale = Math.min(
        Math.max(startScale * (curDist / startDist), 0.2),
        3.5
      );
      const nextRotation = startRotation + (curAngle - startAngle);
      onChange({ scale: nextScale, rotation: nextRotation });
    };

    const onHandleUp = (upEv) => {
      if (upEv.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", onHandleMove);
      window.removeEventListener("pointerup", onHandleUp);
      window.removeEventListener("pointercancel", onHandleUp);
    };

    window.addEventListener("pointermove", onHandleMove);
    window.addEventListener("pointerup", onHandleUp);
    window.addEventListener("pointercancel", onHandleUp);
  };

  const baseW = sticker.width || Math.round(canvasWidth * 0.22);
  const baseH = sticker.height || baseW;
  const renderW = baseW * (sticker.scale || 1);
  const renderH = baseH * (sticker.scale || 1);

  return (
    <div
      data-sticker-uid={sticker.uid}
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
        WebkitUserSelect: "none",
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
          data-sticker-handle="true"
          onPointerDown={handleCornerHandleDown}
          title="Tarik untuk ubah ukuran & putar"
          style={{
            position: "absolute",
            right: -12,
            bottom: -12,
            width: 30,
            height: 30,
            borderRadius: "50%",
            background: "#FF5D8F",
            border: "2.5px solid #F7F8FA",
            color: "#FFFFFF",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 13,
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
    border: "1.5px solid var(--booth-border)",
    borderRadius: 18,
    padding: 18,
    touchAction: "none",
    userSelect: "none",
    WebkitUserSelect: "none",
    transition: "border-color 0.16s ease, background 0.16s ease",
  },
  canvasPanelDropping: {
    borderStyle: "dashed",
    borderColor: "var(--booth-border-strong)",
  },
  canvasPanelDropHover: {
    borderStyle: "dashed",
    borderColor: "var(--booth-accent)",
    background: "rgba(255, 202, 58, 0.06)",
  },
  canvasOuterCenter: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    width: "100%",
    touchAction: "none",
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
    transition: "box-shadow 0.16s ease",
  },
  canvasWrapDropHover: {
    boxShadow: "0 0 0 2.5px var(--booth-accent), 0 14px 36px rgba(0, 0, 0, 0.55)",
  },
  dropPrompt: {
    marginTop: 10,
    textAlign: "center",
    fontSize: 12.5,
    fontWeight: 600,
    color: "var(--booth-accent)",
  },
  baseCanvas: {
    display: "block",
    maxWidth: "100%",
    maxHeight: "60vh",
    width: "auto",
    height: "auto",
    touchAction: "none",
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
    cursor: "grab",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    touchAction: "none",
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  stickerTileDragging: {
    opacity: 0.45,
    borderColor: "var(--booth-accent)",
    borderStyle: "dashed",
  },
  stickerThumb: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    display: "block",
    pointerEvents: "none",
    userSelect: "none",
  },
  dragGhost: {
    position: "fixed",
    top: 0,
    left: 0,
    pointerEvents: "none",
    zIndex: 9998,
    opacity: 0.92,
  },
  dragGhostImg: {
    width: "100%",
    height: "100%",
    objectFit: "contain",
    display: "block",
  },
};
