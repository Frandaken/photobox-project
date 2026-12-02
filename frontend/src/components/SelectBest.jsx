import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { renderComposition } from "../utils/compositor.js";
import BoothTopbar from "./BoothTopbar.jsx";
import { IconAlert, IconCamera, IconClose } from "./BoothIcons.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("SelectBest");
const DRAG_THRESHOLD_PX = 7;

/**
 * SelectBest
 * Pengunjung memilih tepat sejumlah requiredShots untuk masuk ke frame.
 * Mendukung:
 * - Drag & drop foto dari galeri langsung ke slot atau area frame (otomatis terlayout)
 * - Drag & drop antar slot di dalam frame untuk menukar posisi foto
 * - Drag & drop keluar frame untuk mengosongkan slot
 * - Drag & drop file gambar dari komputer/perangkat langsung ke frame
 * - Ketuk/klik foto galeri sebagai alternatif cepat
 */
export default function SelectBest({
  allPhotos = [],
  requiredShots = 1,
  maxPhotos = 15,
  layout,
  background,
  boothName = "Photobox",
  kioskMode = false,
  onAddPhotos,
  onConfirm,
  onBack,
  onTakeMore,
}) {
  const [slotAssignments, setSlotAssignments] = useState(() =>
    Array.from({ length: requiredShots }, () => null)
  );
  const [dragState, setDragState] = useState(null);
  const [isExternalFileDrag, setIsExternalFileDrag] = useState(false);
  const [externalHoverSlot, setExternalHoverSlot] = useState(null);
  const [justDroppedSlot, setJustDroppedSlot] = useState(null);
  const [retakeConfirmOpen, setRetakeConfirmOpen] = useState(false);

  const previewCanvasRef = useRef(null);
  const frameWrapRef = useRef(null);
  const canvasStageRef = useRef(null);
  const pendingDragRef = useRef(null);
  const suppressClickRef = useRef(false);
  const dragStateRef = useRef(null);
  const slotAssignmentsRef = useRef(slotAssignments);
  const dropFlashTimerRef = useRef(null);

  dragStateRef.current = dragState;
  slotAssignmentsRef.current = slotAssignments;

  // Pastikan panjang slotAssignments selalu sinkron dengan requiredShots
  useEffect(() => {
    setSlotAssignments((prev) => {
      if (prev.length === requiredShots) return prev;
      return Array.from({ length: requiredShots }, (_, i) =>
        i < prev.length ? prev[i] : null
      );
    });
  }, [requiredShots]);

  // Bersihkan timer flash saat unmount
  useEffect(() => {
    return () => {
      if (dropFlashTimerRef.current) clearTimeout(dropFlashTimerRef.current);
    };
  }, []);

  // Tutup popup konfirmasi jepret lagi dengan tombol Escape
  useEffect(() => {
    if (!retakeConfirmOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setRetakeConfirmOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [retakeConfirmOpen]);

  const canvasW = layout?.canvasWidth || 1200;
  const canvasH = layout?.canvasHeight || 1800;

  // Normalisasi daftar slot dari layout
  const slots = useMemo(() => {
    if (Array.isArray(layout?.slots) && layout.slots.length > 0) {
      return layout.slots.slice(0, requiredShots);
    }
    return Array.from({ length: requiredShots }, (_, i) => ({
      x: 60,
      y: 60 + i * Math.floor((canvasH - 120) / Math.max(requiredShots, 1)),
      width: canvasW - 120,
      height: Math.floor((canvasH - 120) / Math.max(requiredShots, 1)) - 20,
      label: `Slot ${i + 1}`,
    }));
  }, [layout, requiredShots, canvasW, canvasH]);

  const filledCount = slotAssignments.filter((idx) => idx !== null).length;
  const isDone = filledCount === requiredShots;
  const remaining = Math.max(requiredShots - filledCount, 0);

  // Render pratinjau frame setiap kali penempatan slot berubah
  useEffect(() => {
    let cancelled = false;
    async function updateFrame() {
      if (!previewCanvasRef.current || !layout) return;
      const chosenPhotos = slotAssignments.map((idx) =>
        idx !== null && idx !== undefined ? allPhotos[idx] : null
      );

      await renderComposition(
        previewCanvasRef.current,
        layout,
        background,
        chosenPhotos,
        { showPlaceholders: true, boothName }
      );
      if (cancelled) return;
    }
    updateFrame();
    return () => {
      cancelled = true;
    };
  }, [slotAssignments, allPhotos, layout, background, boothName]);

  const triggerDropFlash = useCallback((slotIdx) => {
    if (slotIdx === null || slotIdx === undefined) return;
    setJustDroppedSlot(slotIdx);
    if (dropFlashTimerRef.current) clearTimeout(dropFlashTimerRef.current);
    dropFlashTimerRef.current = setTimeout(() => {
      setJustDroppedSlot(null);
    }, 420);
  }, []);

  /**
   * Cari slot yang berada tepat di bawah koordinat pointer (clientX, clientY),
   * serta apakah pointer berada di dalam area frame / stage drop-zone.
   */
  const hitTestFrame = useCallback(
    (clientX, clientY) => {
      const wrapEl = frameWrapRef.current;
      const stageEl = canvasStageRef.current;

      let exactSlotIdx = null;
      let nearestSlotIdx = null;
      let isOverCanvas = false;
      let isOverStage = false;

      if (stageEl) {
        const stageRect = stageEl.getBoundingClientRect();
        if (
          clientX >= stageRect.left &&
          clientX <= stageRect.right &&
          clientY >= stageRect.top &&
          clientY <= stageRect.bottom
        ) {
          isOverStage = true;
        }
      }

      if (wrapEl) {
        const rect = wrapEl.getBoundingClientRect();
        if (
          rect.width > 0 &&
          rect.height > 0 &&
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          isOverCanvas = true;
        }

        if (rect.width > 0 && rect.height > 0 && (isOverCanvas || isOverStage)) {
          const relX = ((clientX - rect.left) / rect.width) * canvasW;
          const relY = ((clientY - rect.top) / rect.height) * canvasH;

          let bestDist = Infinity;
          for (let i = 0; i < slots.length; i++) {
            const s = slots[i];
            if (
              relX >= s.x &&
              relX <= s.x + s.width &&
              relY >= s.y &&
              relY <= s.y + s.height
            ) {
              exactSlotIdx = i;
            }
            const cx = s.x + s.width / 2;
            const cy = s.y + s.height / 2;
            const dist = Math.hypot(relX - cx, relY - cy);
            if (dist < bestDist) {
              bestDist = dist;
              nearestSlotIdx = i;
            }
          }
        }
      }

      return {
        exactSlotIdx,
        nearestSlotIdx,
        isOverFrame: isOverCanvas || isOverStage,
      };
    },
    [slots, canvasW, canvasH]
  );

  /**
   * Tentukan slot tujuan otomatis saat foto dijatuhkan ke area frame:
   * 1. Jika jatuh tepat di atas slot tertentu -> pakai slot itu.
   * 2. Jika jatuh di area frame (bukan slot spesifik) -> pakai slot kosong pertama.
   * 3. Jika semua slot sudah penuh -> pakai slot terdekat dari kursor.
   */
  const resolveTargetSlot = useCallback(
    (exactSlotIdx, nearestSlotIdx, currentAssignments) => {
      if (exactSlotIdx !== null && exactSlotIdx !== undefined) {
        return exactSlotIdx;
      }
      const firstEmpty = currentAssignments.indexOf(null);
      if (firstEmpty !== -1) return firstEmpty;
      return nearestSlotIdx !== null ? nearestSlotIdx : 0;
    },
    []
  );

  /**
   * Tempatkan photoIdx ke targetSlotIdx (atau tukar jika photoIdx sudah di slot lain).
   */
  const placePhotoInSlot = useCallback(
    (photoIdx, targetSlotIdx) => {
      if (targetSlotIdx === null || targetSlotIdx === undefined) return;
      log.debug("Placed photo into frame slot", {
        photoIdx: photoIdx + 1,
        targetSlot: targetSlotIdx + 1,
      });
      setSlotAssignments((prev) => {
        const next = [...prev];
        const existingSlot = next.indexOf(photoIdx);
        if (existingSlot === targetSlotIdx) return prev;
        if (existingSlot !== -1) {
          // Tukar posisi jika foto sudah terpasang di slot lain
          next[existingSlot] = next[targetSlotIdx];
          next[targetSlotIdx] = photoIdx;
        } else {
          next[targetSlotIdx] = photoIdx;
        }
        return next;
      });
      triggerDropFlash(targetSlotIdx);
    },
    [triggerDropFlash]
  );

  /**
   * Tukar isi antara dua slot di dalam frame.
   */
  const swapSlots = useCallback(
    (fromSlotIdx, toSlotIdx) => {
      if (
        fromSlotIdx === null ||
        toSlotIdx === null ||
        fromSlotIdx === toSlotIdx
      ) {
        return;
      }
      log.debug("Swapped frame slots", {
        fromSlot: fromSlotIdx + 1,
        toSlot: toSlotIdx + 1,
      });
      setSlotAssignments((prev) => {
        const next = [...prev];
        const temp = next[toSlotIdx];
        next[toSlotIdx] = next[fromSlotIdx];
        next[fromSlotIdx] = temp;
        return next;
      });
      triggerDropFlash(toSlotIdx);
    },
    [triggerDropFlash]
  );

  const handleTogglePhoto = (photoIdx) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setSlotAssignments((prev) => {
      const existingSlot = prev.indexOf(photoIdx);
      if (existingSlot !== -1) {
        const next = [...prev];
        next[existingSlot] = null;
        return next;
      }
      const firstEmpty = prev.indexOf(null);
      if (firstEmpty !== -1) {
        const next = [...prev];
        next[firstEmpty] = photoIdx;
        triggerDropFlash(firstEmpty);
        return next;
      }
      return prev;
    });
  };

  const handleRemoveSlot = (slotIdx) => {
    setSlotAssignments((prev) => {
      if (prev[slotIdx] === null) return prev;
      const next = [...prev];
      next[slotIdx] = null;
      return next;
    });
  };

  const handleAutoFill = () => {
    setSlotAssignments((prev) => {
      const next = [...prev];
      const used = new Set(next.filter((v) => v !== null));
      let photoCursor = 0;
      for (let slotIdx = 0; slotIdx < next.length; slotIdx++) {
        if (next[slotIdx] !== null) continue;
        while (photoCursor < allPhotos.length && used.has(photoCursor)) {
          photoCursor++;
        }
        if (photoCursor < allPhotos.length) {
          next[slotIdx] = photoCursor;
          used.add(photoCursor);
          photoCursor++;
        }
      }
      return next;
    });
  };

  // --- Unified Pointer Drag & Drop (Mouse + Touchscreen Kiosk + Mobile) ---
  const startPendingDrag = (e, payload) => {
    // Hanya tombol mouse kiri atau sentuhan jari/stylus
    if (e.pointerType === "mouse" && e.button !== 0) return;
    pendingDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      ...payload,
    };
  };

  useEffect(() => {
    const handlePointerMove = (e) => {
      const pending = pendingDragRef.current;
      const active = dragStateRef.current;

      if (!pending && !active) return;

      const pointerId = active ? active.pointerId : pending.pointerId;
      if (e.pointerId !== pointerId) return;

      // Auto-scroll ringan bila pengguna menyeret mendekati tepi atas/bawah layar
      if (active) {
        const edgeMargin = 72;
        if (e.clientY < edgeMargin) {
          window.scrollBy(0, -14);
        } else if (e.clientY > window.innerHeight - edgeMargin) {
          window.scrollBy(0, 14);
        }
      }

      if (!active && pending) {
        const dist = Math.hypot(
          e.clientX - pending.startX,
          e.clientY - pending.startY
        );
        if (dist < DRAG_THRESHOLD_PX) return;

        suppressClickRef.current = true;
        const hit = hitTestFrame(e.clientX, e.clientY);
        const resolved = hit.isOverFrame
          ? resolveTargetSlot(
              hit.exactSlotIdx,
              hit.nearestSlotIdx,
              slotAssignmentsRef.current
            )
          : null;

        setDragState({
          pointerId: pending.pointerId,
          source: pending.source,
          photoIdx: pending.photoIdx,
          fromSlotIdx: pending.fromSlotIdx ?? null,
          src: pending.src,
          x: e.clientX,
          y: e.clientY,
          isOverFrame: hit.isOverFrame,
          exactSlotIdx: hit.exactSlotIdx,
          targetSlotIdx: resolved,
        });
        return;
      }

      if (active) {
        const hit = hitTestFrame(e.clientX, e.clientY);
        const resolved = hit.isOverFrame
          ? resolveTargetSlot(
              hit.exactSlotIdx,
              hit.nearestSlotIdx,
              slotAssignmentsRef.current
            )
          : null;

        setDragState((prev) =>
          prev
            ? {
                ...prev,
                x: e.clientX,
                y: e.clientY,
                isOverFrame: hit.isOverFrame,
                exactSlotIdx: hit.exactSlotIdx,
                targetSlotIdx: resolved,
              }
            : null
        );
      }
    };

    const handlePointerUp = (e) => {
      const pending = pendingDragRef.current;
      const active = dragStateRef.current;

      if (pending && e.pointerId === pending.pointerId) {
        pendingDragRef.current = null;
      }

      if (!active || e.pointerId !== active.pointerId) return;

      const hit = hitTestFrame(e.clientX, e.clientY);
      if (hit.isOverFrame) {
        const targetSlot = resolveTargetSlot(
          hit.exactSlotIdx,
          hit.nearestSlotIdx,
          slotAssignmentsRef.current
        );
        if (active.source === "slot") {
          swapSlots(active.fromSlotIdx, targetSlot);
        } else {
          placePhotoInSlot(active.photoIdx, targetSlot);
        }
      } else if (active.source === "slot" && active.fromSlotIdx !== null) {
        // Seret foto keluar dari frame -> kosongkan slot tersebut
        handleRemoveSlot(active.fromSlotIdx);
      }

      setDragState(null);
      // Reset flag suppressClick sesaat setelah event click sinkron lewat
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 40);
    };

    const handlePointerCancel = () => {
      pendingDragRef.current = null;
      setDragState(null);
      suppressClickRef.current = false;
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
    };
  }, [hitTestFrame, resolveTargetSlot, placePhotoInSlot, swapSlots]);

  // --- Native File Drop (Seret file gambar dari komputer langsung ke frame) ---
  const isFileDragEvent = (e) =>
    Array.from(e.dataTransfer?.types || []).includes("Files");

  const handleExternalDragOver = (e) => {
    if (kioskMode || !isFileDragEvent(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!isExternalFileDrag) setIsExternalFileDrag(true);
    const hit = hitTestFrame(e.clientX, e.clientY);
    const target = resolveTargetSlot(
      hit.exactSlotIdx,
      hit.nearestSlotIdx,
      slotAssignments
    );
    setExternalHoverSlot(target);
  };

  const handleExternalDragLeave = (e) => {
    if (kioskMode) return;
    if (!canvasStageRef.current?.contains(e.relatedTarget)) {
      setIsExternalFileDrag(false);
      setExternalHoverSlot(null);
    }
  };

  const handleExternalDrop = async (e) => {
    if (kioskMode || !isFileDragEvent(e)) return;
    e.preventDefault();
    setIsExternalFileDrag(false);
    setExternalHoverSlot(null);

    const files = Array.from(e.dataTransfer?.files || []).filter((f) =>
      f.type.startsWith("image/")
    );
    if (!files.length || !onAddPhotos) return;

    const normalizedMax =
      Number.isFinite(Number(maxPhotos)) && Number(maxPhotos) >= 0
        ? Math.floor(Number(maxPhotos))
        : 15;
    const remainingCap =
      normalizedMax > 0
        ? Math.max(0, normalizedMax - allPhotos.length)
        : files.length;
    if (remainingCap <= 0) return;

    const filesToRead = files.slice(0, remainingCap);

    const readAsDataUrl = (file) =>
      new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });

    const dataUrls = (await Promise.all(filesToRead.map(readAsDataUrl))).filter(
      Boolean
    );
    if (!dataUrls.length) return;

    const startIdx = allPhotos.length;
    log.info("External image files dropped onto frame", {
      count: dataUrls.length,
    });
    onAddPhotos(dataUrls);

    const hit = hitTestFrame(e.clientX, e.clientY);
    setSlotAssignments((prev) => {
      const next = [...prev];
      dataUrls.forEach((_, offset) => {
        const newPhotoIdx = startIdx + offset;
        let targetSlot = null;
        if (offset === 0 && hit.exactSlotIdx !== null) {
          targetSlot = hit.exactSlotIdx;
        } else {
          const firstEmpty = next.indexOf(null);
          if (firstEmpty !== -1) {
            targetSlot = firstEmpty;
          } else if (offset === 0) {
            targetSlot = hit.nearestSlotIdx ?? 0;
          }
        }
        if (targetSlot !== null && targetSlot < next.length) {
          next[targetSlot] = newPhotoIdx;
          triggerDropFlash(targetSlot);
        }
      });
      return next;
    });
  };

  const handleConfirm = () => {
    if (!isDone) return;
    const chosenPhotos = slotAssignments.map((i) => allPhotos[i]);
    onConfirm(chosenPhotos);
  };

  const activeHighlightSlot = isExternalFileDrag
    ? externalHoverSlot
    : dragState?.isOverFrame
    ? dragState.targetSlotIdx
    : null;

  const isAnyDragging = Boolean(dragState) || isExternalFileDrag;
  const hasUnusedPhotos = allPhotos.length > filledCount;

  return (
    <div
      className="booth-screen"
      style={dragState ? { userSelect: "none", cursor: "grabbing" } : undefined}
    >
      <BoothTopbar
        currentStep={4}
        onBack={onBack}
        hideBackgroundStep={Boolean(
          layout?.frameOverlayUrl && layout?.useBackground === false
        )}
      />

      <main className="booth-stage">
        <div>
          <h1 className="booth-heading" style={styles.title}>
            Pilih {requiredShots} pose favoritmu
          </h1>
          <p className="booth-subcopy">
            Tarik foto ke frame agar otomatis terpasang, geser antar slot untuk
            menukar urutan, atau ketuk langsung dari galeri.
          </p>
        </div>

        <div className="booth-workspace-split">
          {/* Left: Live Frame Preview + Interactive Drop Slots */}
          <section style={styles.previewPanel}>
            <div style={styles.panelHeader}>
              <span style={styles.panelTitle}>
                {layout?.name || "Pratinjau frame"}
              </span>
              <span
                style={{
                  ...styles.progressText,
                  color: isDone ? "var(--booth-mint)" : "var(--booth-accent)",
                }}
                className="tabular-nums"
              >
                {isDone
                  ? "Semua slot terisi"
                  : `${filledCount} / ${requiredShots} terisi`}
              </span>
            </div>

            <div
              ref={canvasStageRef}
              onDragOver={handleExternalDragOver}
              onDragLeave={handleExternalDragLeave}
              onDrop={handleExternalDrop}
              style={{
                ...styles.canvasStage,
                ...(isAnyDragging ? styles.canvasStageActive : {}),
                ...(dragState?.isOverFrame || isExternalFileDrag
                  ? styles.canvasStageHover
                  : {}),
              }}
            >
              <div ref={frameWrapRef} style={styles.canvasWrap}>
                <canvas
                  ref={previewCanvasRef}
                  style={{
                    ...styles.canvas,
                    aspectRatio: `${canvasW} / ${canvasH}`,
                  }}
                />

                {/* Interactive 1:1 Slot Overlays */}
                <div style={styles.slotOverlayLayer}>
                  {slots.map((slot, slotIdx) => {
                    const assignedPhotoIdx = slotAssignments[slotIdx];
                    const isFilled = assignedPhotoIdx !== null;
                    const isTarget = activeHighlightSlot === slotIdx;
                    const isBeingDragged =
                      dragState?.source === "slot" &&
                      dragState?.fromSlotIdx === slotIdx;
                    const isJustDropped = justDroppedSlot === slotIdx;

                    const leftPct = (slot.x / canvasW) * 100;
                    const topPct = (slot.y / canvasH) * 100;
                    const widthPct = (slot.width / canvasW) * 100;
                    const heightPct = (slot.height / canvasH) * 100;

                    return (
                      <div
                        key={slotIdx}
                        onPointerDown={(e) => {
                          if (!isFilled) return;
                          e.stopPropagation();
                          startPendingDrag(e, {
                            source: "slot",
                            photoIdx: assignedPhotoIdx,
                            fromSlotIdx: slotIdx,
                            src: allPhotos[assignedPhotoIdx],
                          });
                        }}
                        style={{
                          ...styles.slotHitZone,
                          left: `${leftPct}%`,
                          top: `${topPct}%`,
                          width: `${widthPct}%`,
                          height: `${heightPct}%`,
                          cursor: isFilled
                            ? dragState
                              ? "grabbing"
                              : "grab"
                            : "default",
                          opacity: isBeingDragged ? 0.35 : 1,
                          ...(isAnyDragging && !isTarget
                            ? styles.slotHitZoneHint
                            : {}),
                          ...(isTarget ? styles.slotHitZoneTarget : {}),
                          ...(isJustDropped ? styles.slotHitZoneFlash : {}),
                        }}
                        title={
                          isFilled
                            ? `Slot ${slotIdx + 1}: geser ke slot lain untuk menukar atau tarik keluar untuk mengosongkan`
                            : `Slot ${slotIdx + 1}: jatuhkan foto di sini`
                        }
                      >
                        {isTarget && (
                          <span style={styles.dropHintPill}>
                            {isFilled
                              ? dragState?.source === "slot"
                                ? `Tukar slot ${slotIdx + 1}`
                                : `Ganti slot ${slotIdx + 1}`
                              : `Pasang di slot ${slotIdx + 1}`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {isAnyDragging && (
                <div style={styles.stageDragHint}>
                  {dragState?.isOverFrame || isExternalFileDrag
                    ? activeHighlightSlot !== null
                      ? `Lepas untuk pasang otomatis di Slot ${activeHighlightSlot + 1}`
                      : "Lepas untuk pasang otomatis ke frame"
                    : dragState?.source === "slot"
                    ? "Geser ke slot lain untuk menukar, atau lepas di luar untuk hapus"
                    : "Tarik ke frame untuk pasang otomatis"}
                </div>
              )}
            </div>

            {/* Interactive Slot Controls */}
            <div style={styles.slotList}>
              {Array.from({ length: requiredShots }).map((_, slotIdx) => {
                const photoIdx = slotAssignments[slotIdx];
                const isFilled = photoIdx !== null && photoIdx !== undefined;
                const slotLabel =
                  slots[slotIdx]?.label || `Slot ${slotIdx + 1}`;
                const isTarget = activeHighlightSlot === slotIdx;

                return (
                  <button
                    key={slotIdx}
                    type="button"
                    disabled={!isFilled}
                    onClick={() => isFilled && handleRemoveSlot(slotIdx)}
                    style={{
                      ...styles.slotButton,
                      ...(isFilled ? styles.slotButtonFilled : {}),
                      ...(isTarget ? styles.slotButtonTarget : {}),
                    }}
                    title={isFilled ? "Ketuk untuk kosongkan slot ini" : ""}
                  >
                    <span style={styles.slotNum} className="tabular-nums">
                      {slotIdx + 1}
                    </span>
                    <span style={styles.slotLabel}>
                      {isFilled ? `Foto #${photoIdx + 1}` : slotLabel}
                    </span>
                    {isFilled && <IconClose size={13} />}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right: Photo Gallery & Primary CTA */}
          <section style={styles.galleryPanel}>
            <div style={styles.panelHeader}>
              <span style={styles.panelTitle} className="tabular-nums">
                Jepretanmu ({allPhotos.length})
              </span>
              <div style={styles.headerActions}>
                {!isDone && hasUnusedPhotos && (
                  <button
                    type="button"
                    className="booth-btn-secondary"
                    style={styles.retakeBtn}
                    onClick={handleAutoFill}
                  >
                    <span>Isi otomatis</span>
                  </button>
                )}
                <button
                  type="button"
                  className="booth-btn-secondary"
                  style={styles.retakeBtn}
                  onClick={() => setRetakeConfirmOpen(true)}
                >
                  <IconCamera size={16} />
                  <span>Jepret lagi</span>
                </button>
              </div>
            </div>

            <div className="booth-gallery-grid">
              {allPhotos.map((src, i) => {
                const slotPos = slotAssignments.indexOf(i);
                const isChosen = slotPos !== -1;
                const isDraggingThis =
                  dragState?.source === "gallery" && dragState?.photoIdx === i;

                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleTogglePhoto(i)}
                    onPointerDown={(e) =>
                      startPendingDrag(e, {
                        source: "gallery",
                        photoIdx: i,
                        fromSlotIdx: isChosen ? slotPos : null,
                        src,
                      })
                    }
                    style={{
                      ...styles.photoTile,
                      borderColor: isDraggingThis
                        ? "var(--booth-accent)"
                        : isChosen
                        ? "var(--booth-accent)"
                        : "var(--booth-border)",
                      borderStyle: isDraggingThis ? "dashed" : "solid",
                      opacity: isDraggingThis ? 0.42 : 1,
                    }}
                    className="card-interactive"
                    aria-pressed={isChosen}
                    title="Tarik ke frame atau ketuk untuk memilih"
                  >
                    <img
                      src={src}
                      alt={`Jepretan ${i + 1}`}
                      draggable={false}
                      style={styles.photoImg}
                    />
                    {isChosen && (
                      <span
                        style={styles.orderTag}
                        className="pop-badge tabular-nums"
                      >
                        {slotPos + 1}
                      </span>
                    )}
                    <span style={styles.indexLabel} className="tabular-nums">
                      #{i + 1}
                    </span>
                  </button>
                );
              })}
            </div>

            <div style={styles.ctaWrap}>
              <button
                type="button"
                className="booth-btn-primary"
                style={{ width: "100%" }}
                disabled={!isDone}
                onClick={handleConfirm}
              >
                {isDone
                  ? "Lanjut tambah stiker"
                  : `Pilih ${remaining} foto lagi`}
              </button>
            </div>
          </section>
        </div>
      </main>

      {/* Floating Drag Ghost Preview */}
      {dragState && (
        <div
          style={{
            ...styles.dragGhost,
            transform: `translate3d(${dragState.x - 56}px, ${
              dragState.y - 44
            }px, 0) rotate(${dragState.isOverFrame ? 0 : -4}deg) scale(${
              dragState.isOverFrame ? 0.94 : 1.04
            })`,
            borderColor: dragState.isOverFrame
              ? "var(--booth-mint)"
              : "var(--booth-accent)",
          }}
        >
          <img
            src={dragState.src}
            alt=""
            draggable={false}
            style={styles.dragGhostImg}
          />
          <span style={styles.dragGhostTag} className="tabular-nums">
            {dragState.isOverFrame && dragState.targetSlotIdx !== null
              ? `Slot ${dragState.targetSlotIdx + 1}`
              : `#${dragState.photoIdx + 1}`}
          </span>
        </div>
      )}

      {/* Popup Konfirmasi Jepret Lagi */}
      {retakeConfirmOpen &&
        (() => {
          const modal = (
            <div
              className="booth-confirm-backdrop no-print"
              role="dialog"
              aria-modal="true"
              aria-labelledby="retake-confirm-title"
              aria-describedby="retake-confirm-desc"
              onClick={(e) => {
                if (e.target === e.currentTarget) setRetakeConfirmOpen(false);
              }}
            >
              <div className="booth-confirm-card hero-reveal">
                <div className="booth-confirm-header">
                  <div className="booth-confirm-icon">
                    <IconAlert size={22} />
                  </div>
                  <button
                    type="button"
                    className="booth-confirm-close"
                    onClick={() => setRetakeConfirmOpen(false)}
                    aria-label="Tutup dialog"
                  >
                    <IconClose size={16} />
                  </button>
                </div>

                <h2 id="retake-confirm-title" className="booth-confirm-title">
                  Mau foto ulang dari awal?
                </h2>
                <p id="retake-confirm-desc" className="booth-confirm-desc">
                  Kalau foto ulang, semua foto yang sudah kamu ambil sebelumnya
                  akan hilang. Mau ulang dari awal atau tetap simpan foto lama?
                </p>

                <div style={styles.retakeModalChoices}>
                  <button
                    type="button"
                    className="booth-confirm-danger"
                    style={styles.retakeChoiceBtn}
                    onClick={() => {
                      setRetakeConfirmOpen(false);
                      onTakeMore?.("retake");
                    }}
                  >
                    <span style={styles.retakeChoiceTitle}>Foto ulang</span>
                    <span style={styles.retakeChoiceSubDark}>
                      Hapus semua fotomu sebelumnya dan jepret dari awal
                    </span>
                  </button>

                  <button
                    type="button"
                    className="booth-btn-primary"
                    style={styles.retakeChoiceBtn}
                    onClick={() => {
                      setRetakeConfirmOpen(false);
                      onTakeMore?.("keep");
                    }}
                  >
                    <span style={styles.retakeChoiceTitle}>
                      Simpan foto lama
                    </span>
                    <span style={styles.retakeChoiceSubDark}>
                      Simpan jepretan yang ada dan tambah foto baru
                    </span>
                  </button>

                  <button
                    type="button"
                    className="booth-confirm-cancel"
                    style={styles.retakeCancelBtn}
                    onClick={() => setRetakeConfirmOpen(false)}
                  >
                    Batal
                  </button>
                </div>
              </div>
            </div>
          );
          return typeof document !== "undefined"
            ? createPortal(modal, document.body)
            : modal;
        })()}
    </div>
  );
}

const styles = {
  title: {
    fontSize: "clamp(26px, 4vw, 34px)",
  },
  previewPanel: {
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 18,
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  },
  galleryPanel: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  panelHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
  },
  headerActions: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  panelTitle: {
    fontFamily: "var(--font-display)",
    fontSize: 17,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
  progressText: {
    fontSize: 13,
    fontWeight: 600,
  },
  canvasStage: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 14,
    borderRadius: 14,
    background: "rgba(19, 21, 31, 0.55)",
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: "transparent",
    transition: "border-color 0.16s ease, background 0.16s ease",
  },
  canvasStageActive: {
    borderColor: "var(--booth-border-strong)",
    background: "rgba(19, 21, 31, 0.72)",
  },
  canvasStageHover: {
    borderColor: "var(--booth-accent)",
    background: "rgba(255, 202, 58, 0.08)",
  },
  canvasWrap: {
    position: "relative",
    display: "inline-block",
    lineHeight: 0,
    maxWidth: "100%",
  },
  canvas: {
    maxWidth: "100%",
    maxHeight: "48vh",
    width: "auto",
    height: "auto",
    borderRadius: 6,
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.45)",
    display: "block",
  },
  slotOverlayLayer: {
    position: "absolute",
    inset: 0,
    borderRadius: 6,
    overflow: "hidden",
  },
  slotHitZone: {
    position: "absolute",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    border: "2px solid transparent",
    borderRadius: 4,
    touchAction: "none",
    userSelect: "none",
    transition:
      "background 0.14s ease, border-color 0.14s ease, box-shadow 0.18s ease, opacity 0.14s ease",
  },
  slotHitZoneHint: {
    border: "2px dashed rgba(255, 202, 58, 0.55)",
    background: "rgba(19, 21, 31, 0.18)",
  },
  slotHitZoneTarget: {
    border: "2.5px solid var(--booth-accent)",
    background: "rgba(255, 202, 58, 0.28)",
    boxShadow: "inset 0 0 0 2px rgba(19, 21, 31, 0.35)",
  },
  slotHitZoneFlash: {
    border: "2.5px solid var(--booth-mint)",
    background: "rgba(52, 211, 153, 0.22)",
  },
  dropHintPill: {
    background: "rgba(19, 21, 31, 0.9)",
    color: "var(--booth-accent)",
    border: "1px solid var(--booth-accent)",
    borderRadius: 8,
    padding: "4px 9px",
    fontSize: 11,
    fontWeight: 700,
    lineHeight: 1.2,
    textAlign: "center",
    pointerEvents: "none",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.45)",
  },
  stageDragHint: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--booth-accent)",
    textAlign: "center",
    lineHeight: 1.35,
  },
  slotList: {
    display: "flex",
    flexWrap: "wrap",
    gap: 8,
  },
  slotButton: {
    display: "inline-flex",
    alignItems: "center",
    gap: 7,
    minHeight: 38,
    padding: "6px 12px",
    borderRadius: 10,
    border: "1px dashed var(--booth-border-strong)",
    background: "transparent",
    color: "var(--booth-muted)",
    fontSize: 13,
    fontWeight: 600,
    cursor: "default",
    transition: "border-color 0.15s ease, background 0.15s ease",
  },
  slotButtonFilled: {
    border: "1px solid var(--booth-accent)",
    background: "rgba(255, 202, 58, 0.14)",
    color: "var(--booth-paper)",
    cursor: "pointer",
  },
  slotButtonTarget: {
    border: "1px solid var(--booth-mint)",
    background: "rgba(52, 211, 153, 0.18)",
    color: "var(--booth-paper)",
  },
  slotNum: {
    fontWeight: 700,
    color: "var(--booth-accent)",
  },
  slotLabel: {
    whiteSpace: "nowrap",
  },
  retakeBtn: {
    minHeight: 40,
    padding: "6px 14px",
    fontSize: 13,
  },
  photoTile: {
    position: "relative",
    aspectRatio: "4 / 3",
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 2.5,
    borderStyle: "solid",
    background: "#0C0E16",
    padding: 0,
    cursor: "grab",
    touchAction: "none",
    userSelect: "none",
  },
  photoImg: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
    pointerEvents: "none",
  },
  orderTag: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: "50%",
    background: "var(--booth-accent)",
    color: "var(--booth-accent-ink)",
    fontFamily: "var(--font-display)",
    fontSize: 14,
    fontWeight: 800,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 4px 10px rgba(0, 0, 0, 0.4)",
    pointerEvents: "none",
  },
  indexLabel: {
    position: "absolute",
    left: 8,
    bottom: 6,
    fontSize: 11,
    fontWeight: 700,
    color: "#FFFFFF",
    textShadow: "0 1px 4px rgba(0, 0, 0, 0.85)",
    pointerEvents: "none",
  },
  ctaWrap: {
    marginTop: 8,
  },
  dragGhost: {
    position: "fixed",
    top: 0,
    left: 0,
    width: 112,
    height: 84,
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 2.5,
    borderStyle: "solid",
    boxShadow: "0 18px 36px rgba(0, 0, 0, 0.55)",
    pointerEvents: "none",
    zIndex: 9998,
    willChange: "transform",
    background: "#0C0E16",
  },
  dragGhostImg: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  dragGhostTag: {
    position: "absolute",
    right: 6,
    bottom: 6,
    background: "rgba(19, 21, 31, 0.88)",
    color: "var(--booth-accent)",
    fontSize: 11,
    fontWeight: 800,
    padding: "2px 7px",
    borderRadius: 6,
  },
  retakeModalChoices: {
    marginTop: 20,
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  retakeChoiceBtn: {
    width: "100%",
    minHeight: 56,
    padding: "11px 16px",
    borderRadius: 12,
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    justifyContent: "center",
    gap: 2,
    textAlign: "left",
  },
  retakeChoiceTitle: {
    fontSize: 15,
    fontWeight: 700,
    lineHeight: 1.2,
  },
  retakeChoiceSubDark: {
    fontSize: 12,
    fontWeight: 500,
    opacity: 0.82,
    lineHeight: 1.3,
  },
  retakeCancelBtn: {
    width: "100%",
    marginTop: 2,
  },
};
