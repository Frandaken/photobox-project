import React, { useEffect, useState, useCallback } from "react";
import BoothTopbar from "./BoothTopbar.jsx";

export default function LayoutPicker({ onSelect, onBack }) {
  const [layouts, setLayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadLayouts = useCallback(() => {
    setLoading(true);
    setLoadError(false);
    fetch("/api/layouts")
      .then((res) => {
        if (!res.ok) throw new Error("Gagal memuat");
        return res.json();
      })
      .then((data) => setLayouts(Array.isArray(data) ? data : []))
      .catch(() => {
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
