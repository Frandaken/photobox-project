import React, { useEffect, useState, useCallback } from "react";
import BoothTopbar from "./BoothTopbar.jsx";

export default function BackgroundPicker({ onSelect, onBack }) {
  const [backgrounds, setBackgrounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadBackgrounds = useCallback(() => {
    setLoading(true);
    setLoadError(false);
    fetch("/api/backgrounds")
      .then((res) => {
        if (!res.ok) throw new Error("Gagal memuat");
        return res.json();
      })
      .then((data) => setBackgrounds(Array.isArray(data) ? data : []))
      .catch(() => {
        setBackgrounds([]);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadBackgrounds();
  }, [loadBackgrounds]);

  return (
    <div className="booth-screen">
      <BoothTopbar currentStep={2} onBack={onBack} />

      <main className="booth-stage">
        <div>
          <h1 className="booth-heading" style={styles.title}>
            Pilih warna latar
          </h1>
          <p className="booth-subcopy">
            Warna atau motif ini bakal jadi bingkai di sekeliling fotomu.
          </p>
        </div>

        {loading && (
          <div style={styles.stateBox}>Menyiapkan pilihan warna latar…</div>
        )}

        {!loading && (loadError || backgrounds.length === 0) && (
          <div style={styles.stateBox}>
            <p style={{ margin: "0 0 14px", color: "var(--booth-paper)" }}>
              Pilihan warna latar belum bisa dimuat dari server.
            </p>
            <button
              type="button"
              className="booth-btn-secondary"
              onClick={loadBackgrounds}
            >
              Coba muat ulang
            </button>
          </div>
        )}

        {!loading && backgrounds.length > 0 && (
          <div className="booth-theme-grid">
            {backgrounds.map((bg) => (
              <button
                key={bg.id}
                type="button"
                className="booth-choice-tile"
                onClick={() => onSelect(bg)}
              >
                <div
                  style={{
                    ...styles.swatch,
                    background: bg.imageUrl
                      ? `url(${bg.imageUrl}) center/cover`
                      : bg.thumbColor,
                  }}
                />
                <span style={styles.cardName}>{bg.name}</span>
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
  swatch: {
    width: "100%",
    aspectRatio: "4 / 3",
    borderRadius: 10,
    border: "1px solid rgba(255, 255, 255, 0.14)",
    boxShadow: "inset 0 1px 4px rgba(0, 0, 0, 0.18)",
  },
  cardName: {
    fontFamily: "var(--font-display)",
    fontSize: 16,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
};
