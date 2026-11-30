import React, { useEffect, useState, useCallback } from "react";
import BoothTopbar from "./BoothTopbar.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("LayoutPicker");

export default function LayoutPicker({ onSelect, onBack }) {
  const [layouts, setLayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadLayouts = useCallback(() => {
    const startMs = Date.now();
    setLoading(true);
    setLoadError(false);
    log.debug("Fetching /api/layouts");
    fetch("/api/layouts")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text.trim()) throw new Error("Respons kosong");
        return JSON.parse(text);
      })
      .then((data) => {
        const list = Array.isArray(data) ? data : [];
        log.info("Loaded layouts", {
          count: list.length,
          durationMs: Date.now() - startMs,
        });
        setLayouts(list);
      })
      .catch((err) => {
        log.warn("Failed to load layouts", {
          error: err?.message,
          durationMs: Date.now() - startMs,
        });
        setLayouts([]);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadLayouts();
  }, [loadLayouts]);

  return (
    <div className="booth-screen">
      <BoothTopbar currentStep={1} onBack={onBack} />

      <main className="booth-stage">
        <div>
          <h1 className="booth-heading" style={styles.title}>
            Mau gaya strip yang mana?
          </h1>
          <p className="booth-subcopy">
            Pilih susunan dan jumlah foto yang ingin kamu cetak.
          </p>
        </div>

        {loading && (
          <div style={styles.stateBox}>Menyiapkan pilihan frame…</div>
        )}

        {!loading && (loadError || layouts.length === 0) && (
          <div style={styles.stateBox}>
            <p style={{ margin: "0 0 14px", color: "var(--booth-paper)" }}>
              Pilihan frame belum bisa dimuat dari server.
            </p>
            <button
              type="button"
              className="booth-btn-secondary"
              onClick={loadLayouts}
            >
              Coba muat ulang
            </button>
          </div>
        )}

        {!loading && layouts.length > 0 && (
          <div className="booth-picker-grid">
            {layouts.map((layout) => (
              <button
                key={layout.id}
                type="button"
                className="booth-choice-tile"
                onClick={() => onSelect(layout)}
              >
                <div style={styles.previewStage}>
                  <div
                    style={{
                      ...styles.paperFrame,
                      aspectRatio: `${layout.canvasWidth} / ${layout.canvasHeight}`,
                    }}
                  >
                    {layout.slots.map((slot, i) => (
                      <div
                        key={i}
                        style={{
                          position: "absolute",
                          left: `${(slot.x / layout.canvasWidth) * 100}%`,
                          top: `${(slot.y / layout.canvasHeight) * 100}%`,
                          width: `${(slot.width / layout.canvasWidth) * 100}%`,
                          height: `${(slot.height / layout.canvasHeight) * 100}%`,
                          background: "#262B40",
                          borderRadius: 2,
                        }}
                      />
                    ))}
                    {layout.frameOverlayUrl && (
                      <img
                        src={layout.frameOverlayUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                        style={{
                          position: "absolute",
                          inset: 0,
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          pointerEvents: "none",
                        }}
                      />
                    )}
                    {(layout.elements || []).map((el, idx) => (
                      <div
                        key={el.id || idx}
                        style={{
                          position: "absolute",
                          left: `${(el.x / layout.canvasWidth) * 100}%`,
                          top: `${(el.y / layout.canvasHeight) * 100}%`,
                          width: `${(el.width / layout.canvasWidth) * 100}%`,
                          height: `${(el.height / layout.canvasHeight) * 100}%`,
                          background:
                            el.type === "qrcode"
                              ? el.transparentBg
                                ? "rgba(255,255,255,0.6)"
                                : el.bgColor || "#FFFFFF"
                              : el.bgColor || "transparent",
                          border:
                            el.type === "qrcode"
                              ? "1px solid rgba(19,21,31,0.45)"
                              : "1px dashed rgba(19,21,31,0.35)",
                          borderRadius: 2,
                          pointerEvents: "none",
                        }}
                      />
                    ))}
                  </div>
                </div>

                <div style={styles.metaBlock}>
                  <span style={styles.cardName}>{layout.name}</span>
                  <span style={styles.cardMeta} className="tabular-nums">
                    {layout.requiredShots} foto, ukuran {layout.paperHint}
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
  title: {
    fontSize: "clamp(26px, 4vw, 36px)",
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
  previewStage: {
    width: "100%",
    height: 168,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(19, 21, 31, 0.55)",
    borderRadius: 10,
    padding: 14,
  },
  paperFrame: {
    position: "relative",
    height: "100%",
    maxWidth: "100%",
    background: "var(--booth-paper)",
    borderRadius: 4,
    overflow: "hidden",
    boxShadow: "0 8px 20px rgba(0, 0, 0, 0.35)",
  },
  metaBlock: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    width: "100%",
  },
  cardName: {
    fontFamily: "var(--font-display)",
    fontSize: 17,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
  cardMeta: {
    fontSize: 13,
    color: "var(--booth-muted)",
  },
};
