import React, { useEffect, useState, useCallback } from "react";
import BoothTopbar from "./BoothTopbar.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("BackgroundPicker");

export default function BackgroundPicker({ onSelect, onBack }) {
  const [backgrounds, setBackgrounds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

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
