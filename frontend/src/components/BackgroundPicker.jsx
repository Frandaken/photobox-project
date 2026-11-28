import React, { useEffect, useState, useCallback, useRef } from "react";
import BoothTopbar from "./BoothTopbar.jsx";
import { IconCheck, IconImagePlus, IconTrash, IconUpload } from "./BoothIcons.jsx";
import { prepareBackgroundImageFile } from "../utils/compositor.js";
import { createLogger } from "../utils/logger.js";

const log = createLogger("BackgroundPicker");

/**
 * Miniature proportional frame preview showing how a color or image background
 * scales to fit the currently chosen frame layout.
 */
function FrameBackgroundPreview({ background, layout, height = 112 }) {
  const canvasW = layout?.canvasWidth || 1200;
  const canvasH = layout?.canvasHeight || 1800;
  const ratio = canvasW / canvasH;
  const fitMode = background?.fitMode === "contain" ? "contain" : "cover";

  // Keep the mini frame cleanly proportioned inside the preview stage
  const maxW = Math.round(height * 1.45);
  let frameW = Math.round(height * ratio);
  let frameH = height;
  if (frameW > maxW) {
    frameW = maxW;
    frameH = Math.round(maxW / ratio);
  }

  const slots = Array.isArray(layout?.slots) ? layout.slots : [];

  return (
    <div style={{ ...styles.previewBackdrop, minHeight: height + 20 }}>
      <div
        style={{
          ...styles.miniFrame,
          width: frameW,
          height: frameH,
          backgroundColor: background?.thumbColor || "#1C2030",
        }}
      >
        {background?.imageUrl && (
          <img
            src={background.imageUrl}
            alt={background.name || "Latar gambar"}
            draggable={false}
            style={{
              ...styles.miniFrameImg,
              objectFit: fitMode,
            }}
          />
        )}

        {/* Faint photo-slot guides so user sees exact frame composition */}
        {slots.map((slot, idx) => (
          <div
            key={idx}
            style={{
              ...styles.miniSlot,
              left: `${(slot.x / canvasW) * 100}%`,
              top: `${(slot.y / canvasH) * 100}%`,
              width: `${(slot.width / canvasW) * 100}%`,
              height: `${(slot.height / canvasH) * 100}%`,
              borderRadius: slot.borderRadius
                ? `${Math.max(1, (slot.borderRadius / canvasW) * frameW)}px`
                : 2,
            }}
          />
        ))}
      </div>
    </div>
  );
}

export default function BackgroundPicker({ layout, onSelect, onBack }) {
  const [backgrounds, setBackgrounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [customBg, setCustomBg] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const fileInputRef = useRef(null);

  const loadBackgrounds = useCallback(() => {
    const startMs = Date.now();
    setLoading(true);
    setLoadError(false);
    log.debug("Fetching /api/backgrounds");
    fetch("/api/backgrounds")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text.trim()) throw new Error("Respons kosong");
        return JSON.parse(text);
      })
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        log.info("Loaded backgrounds", {
          count: list.length,
          durationMs: Date.now() - startMs,
        });
        setBackgrounds(list);
      })
      .catch((err) => {
        log.warn("Failed to load backgrounds", {
          error: err?.message,
          durationMs: Date.now() - startMs,
        });
        setBackgrounds([]);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadBackgrounds();
  }, [loadBackgrounds]);

  const handleImageFile = useCallback(async (file) => {
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const prepared = await prepareBackgroundImageFile(file, 2000);
      const nextCustom = {
        id: `custom-bg-${Date.now()}`,
        name: prepared.name || "Gambar Kustom",
        thumbColor: "#13151F",
        imageUrl: prepared.dataUrl,
        fitMode: "cover",
        isCustom: true,
      };
      log.info("Prepared custom background image", {
        name: nextCustom.name,
        width: prepared.width,
        height: prepared.height,
      });
      setCustomBg(nextCustom);
    } catch (err) {
      log.warn("Custom background upload failed", { error: err?.message });
      setUploadError(err?.message || "Gagal memuat file gambar.");
    } finally {
      setUploading(false);
    }
  }, []);

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    if (file) handleImageFile(file);
    e.target.value = "";
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = Array.from(e.dataTransfer?.files || []).find((f) =>
      f.type?.startsWith("image/")
    );
    if (!file) {
      setUploadError("Seret file gambar berformat PNG, JPG, atau WebP.");
      return;
    }
    handleImageFile(file);
  };

  return (
    <div className="booth-screen">
      <BoothTopbar currentStep={2} onBack={onBack} />

      <main
        className="booth-stage"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*"
          style={{ display: "none" }}
          onChange={handleFileInputChange}
        />

        <div style={styles.headerRow}>
          <div>
            <h1 className="booth-heading" style={styles.title}>
              Pilih latar frame
            </h1>
            <p className="booth-subcopy">
              Pilih warna, motif gambar, atau unggah gambarmu sendiri — otomatis
              menyesuaikan bentuk frame{" "}
              {layout?.name ? `(${layout.name})` : ""}.
            </p>
          </div>
        </div>

        {uploadError && (
          <div style={styles.errorBanner} role="alert">
            <span>{uploadError}</span>
            <button
              type="button"
              style={styles.dismissBtn}
              onClick={() => setUploadError(null)}
            >
              Tutup
            </button>
          </div>
        )}

        {/* Custom Uploaded Image Live Frame Preview */}
        {customBg && (
          <section style={styles.customPanel} className="pop-badge">
            <div style={styles.customPreviewCol}>
              <FrameBackgroundPreview
                background={customBg}
                layout={layout}
                height={152}
              />
            </div>

            <div style={styles.customMetaCol}>
              <div>
                <span style={styles.customKicker}>Latar gambarmu</span>
                <h2 className="booth-heading" style={styles.customName}>
                  {customBg.name}
                </h2>
                <p style={styles.customHint}>
                  Gambar otomatis diskalakan proporsional untuk frame{" "}
                  <strong>{layout?.name || "terpilih"}</strong>.
                </p>
              </div>

              <div style={styles.fitToggleRow}>
                <span style={styles.fitLabel}>Penyesuaian gambar:</span>
                <div style={styles.segmented}>
                  <button
                    type="button"
                    style={{
                      ...styles.segBtn,
                      ...(customBg.fitMode !== "contain"
                        ? styles.segBtnActive
                        : {}),
                    }}
                    onClick={() =>
                      setCustomBg((prev) =>
                        prev ? { ...prev, fitMode: "cover" } : prev
                      )
                    }
                  >
                    Isi penuh frame
                  </button>
                  <button
                    type="button"
                    style={{
                      ...styles.segBtn,
                      ...(customBg.fitMode === "contain"
                        ? styles.segBtnActive
                        : {}),
                    }}
                    onClick={() =>
                      setCustomBg((prev) =>
                        prev ? { ...prev, fitMode: "contain" } : prev
                      )
                    }
                  >
                    Muat utuh
                  </button>
                </div>
              </div>

              <div style={styles.customActions}>
                <button
                  type="button"
                  className="booth-btn-primary"
                  onClick={() => onSelect(customBg)}
                >
                  <IconCheck size={17} />
                  <span>Pakai latar ini</span>
                </button>
                <button
                  type="button"
                  className="booth-btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <IconImagePlus size={16} />
                  <span>Ganti gambar</span>
                </button>
                <button
                  type="button"
                  className="booth-btn-danger"
                  onClick={() => setCustomBg(null)}
                >
                  <IconTrash size={15} />
                  <span>Batal</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {loading && (
          <div style={styles.stateBox}>Menyiapkan pilihan latar frame…</div>
        )}

        {!loading && loadError && backgrounds.length === 0 && (
          <div style={styles.stateBox}>
            <p style={{ margin: "0 0 14px", color: "var(--booth-paper)" }}>
              Pilihan latar bawaan belum bisa dimuat dari server. Kamu tetap
              bisa mengunggah gambar latar sendiri.
            </p>
            <div style={styles.stateActions}>
              <button
                type="button"
                className="booth-btn-secondary"
                onClick={loadBackgrounds}
              >
                Coba muat ulang
              </button>
              <button
                type="button"
                className="booth-btn-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                <IconUpload size={17} />
                <span>Unggah gambar latar</span>
              </button>
            </div>
          </div>
        )}

        {!loading && (
          <div className="booth-theme-grid">
            {backgrounds.map((bg) => (
              <button
                key={bg.id}
                type="button"
                className="booth-choice-tile"
                onClick={() => onSelect(bg)}
              >
                <FrameBackgroundPreview
                  background={bg}
                  layout={layout}
                  height={112}
                />
                <div style={styles.cardFooter}>
                  <span style={styles.cardName}>{bg.name}</span>
                  <span style={styles.cardMeta}>
                    {bg.imageUrl ? "Gambar · Fit otomatis" : "Warna polos"}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

const styles = {
  headerRow: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
  },
  title: {
    fontSize: "clamp(26px, 4vw, 36px)",
  },
  errorBanner: {
    marginTop: 16,
    padding: "12px 16px",
    borderRadius: 12,
    background: "rgba(255, 93, 143, 0.12)",
    border: "1px solid rgba(255, 93, 143, 0.4)",
    color: "#FF9EB9",
    fontSize: 13,
    fontWeight: 600,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  dismissBtn: {
    border: "none",
    background: "transparent",
    color: "var(--booth-paper)",
    fontSize: 12,
    fontWeight: 700,
    cursor: "pointer",
    padding: "4px 8px",
  },
  customPanel: {
    marginTop: 20,
    padding: 18,
    borderRadius: 18,
    background: "var(--booth-surface)",
    border: "1.5px solid var(--booth-accent)",
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: 20,
    alignItems: "center",
  },
  customPreviewCol: {
    width: "100%",
  },
  customMetaCol: {
    display: "flex",
    flexDirection: "column",
    gap: 14,
  },
  customKicker: {
    display: "inline-block",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: "var(--booth-accent)",
    marginBottom: 4,
  },
  customName: {
    fontSize: 20,
    wordBreak: "break-word",
  },
  customHint: {
    margin: "4px 0 0",
    fontSize: 13,
    color: "var(--booth-muted)",
    lineHeight: 1.5,
  },
  fitToggleRow: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  fitLabel: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--booth-muted)",
  },
  segmented: {
    display: "inline-flex",
    padding: 4,
    borderRadius: 10,
    background: "var(--booth-canvas)",
    border: "1px solid var(--booth-border)",
    gap: 4,
    alignSelf: "flex-start",
  },
  segBtn: {
    border: "none",
    borderRadius: 7,
    padding: "7px 12px",
    background: "transparent",
    color: "var(--booth-muted)",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    transition: "background 0.14s ease, color 0.14s ease",
  },
  segBtnActive: {
    background: "var(--booth-accent)",
    color: "var(--booth-accent-ink)",
  },
  customActions: {
    display: "flex",
    flexWrap: "wrap",
    gap: 10,
  },
  stateBox: {
    marginTop: 28,
    padding: "32px 24px",
    borderRadius: 16,
    border: "1px solid var(--booth-border)",
    background: "var(--booth-surface)",
    color: "var(--booth-muted)",
    textAlign: "center",
    fontSize: 15,
  },
  stateActions: {
    display: "flex",
    justifyContent: "center",
    gap: 12,
    flexWrap: "wrap",
  },
  previewBackdrop: {
    width: "100%",
    borderRadius: 10,
    background: "rgba(19, 21, 31, 0.72)",
    border: "1px solid rgba(255, 255, 255, 0.08)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 10,
    overflow: "hidden",
  },
  miniFrame: {
    position: "relative",
    borderRadius: 4,
    overflow: "hidden",
    boxShadow: "0 6px 16px rgba(0, 0, 0, 0.45)",
    border: "1px solid rgba(255, 255, 255, 0.16)",
    flexShrink: 0,
  },
  miniFrameImg: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    display: "block",
    pointerEvents: "none",
  },
  miniSlot: {
    position: "absolute",
    background: "rgba(19, 21, 31, 0.34)",
    border: "1px solid rgba(255, 255, 255, 0.45)",
    pointerEvents: "none",
  },
  uploadTile: {
    borderStyle: "dashed",
    borderColor: "var(--booth-border-strong)",
    background: "rgba(255, 202, 58, 0.04)",
  },
  uploadTileDragOver: {
    borderColor: "var(--booth-accent)",
    background: "rgba(255, 202, 58, 0.14)",
  },
  uploadTileStage: {
    width: "100%",
    minHeight: 132,
    borderRadius: 10,
    background: "rgba(19, 21, 31, 0.55)",
    border: "1px dashed rgba(255, 202, 58, 0.35)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    padding: 12,
  },
  uploadIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 12,
    background: "rgba(255, 202, 58, 0.14)",
    color: "var(--booth-accent)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  uploadHintText: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--booth-muted)",
    textAlign: "center",
  },
  cardFooter: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    gap: 2,
  },
  cardName: {
    fontFamily: "var(--font-display)",
    fontSize: 16,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
  cardMeta: {
    fontSize: 12,
    color: "var(--booth-muted)",
  },
};
