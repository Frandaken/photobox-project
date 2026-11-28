import React from "react";
import { IconCamera } from "./BoothIcons.jsx";
import PWAInstallButton from "./PWAInstallButton.jsx";

export default function IdleScreen({ onStart, settings }) {
  const boothName =
    typeof settings?.boothName === "string" && settings.boothName.trim()
      ? settings.boothName.trim()
      : "Photobox";
  const logoUrl =
    typeof settings?.logoUrl === "string" && settings.logoUrl.trim()
      ? settings.logoUrl.trim()
      : null;

  return (
    <main
      className="booth-screen"
      style={styles.shell}
      onClick={onStart}
      role="button"
      tabIndex={0}
      aria-label={`Mulai sesi ${boothName}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onStart();
        }
      }}
    >
      {/* Clean brand top bar with kiosk install action (hidden once installed) */}
      <div style={styles.brandBar}>
        <div style={styles.brandIdentity}>
          {logoUrl && (
            <img
              src={logoUrl}
              alt={`Logo ${boothName}`}
              style={styles.brandLogo}
            />
          )}
          <span style={styles.wordmark}>{boothName}</span>
        </div>
        <PWAInstallButton />
      </div>

      {/* Split Hero Stage — single orchestrated reveal */}
      <div className="booth-idle-grid hero-reveal">
        {/* Left: Direct playful welcome & single primary CTA */}
        <section style={styles.copyCol}>
          <h1 className="booth-heading" style={styles.headline}>
            Siap gaya di depan kamera?
          </h1>
          <p style={styles.lead}>
            Pilih strip favoritmu, jepret pose terbaik, tempel stiker seru, lalu
            bawa pulang hasilnya lewat QR atau langsung cetak.
          </p>

          <div style={styles.actionGroup}>
            <button
              type="button"
              className="booth-btn-primary"
              style={styles.startBtn}
              onClick={(e) => {
                e.stopPropagation();
                onStart();
              }}
            >
              <IconCamera size={20} />
              <span>Mulai foto</span>
            </button>
            <span style={styles.tapNote}>
              Atau ketuk di mana saja di layar ini
            </span>
          </div>
        </section>

        {/* Right: Focal Visual Anchor — Tactile Physical Photo Strips */}
        <section style={styles.visualCol} aria-hidden="true">
          <div style={styles.stripStage}>
            {/* Back strip (own independent bobbing animation) */}
            <div className="idle-strip-back" style={styles.stripBack}>
              <div style={{ ...styles.stripFrame, background: "#38BDF8" }}>
                <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                  <circle cx="46" cy="36" r="15" fill="#13151F" />
                  <path d="M22 84 C22 58 70 58 70 84 Z" fill="#13151F" />
                  <circle cx="80" cy="40" r="13" fill="#FFCA3A" />
                  <path d="M60 84 C60 62 100 62 100 84 Z" fill="#FFCA3A" />
                </svg>
              </div>
              <div style={{ ...styles.stripFrame, background: "#34D399" }}>
                <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                  <circle cx="60" cy="34" r="16" fill="#13151F" />
                  <path d="M32 84 C32 56 88 56 88 84 Z" fill="#13151F" />
                  <circle cx="86" cy="24" r="7" fill="#F7F8FA" />
                </svg>
              </div>
              <div style={{ ...styles.stripFrame, background: "#A78BFA" }}>
                <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                  <circle cx="44" cy="38" r="14" fill="#13151F" />
                  <path d="M22 84 C22 60 66 60 66 84 Z" fill="#13151F" />
                  <circle cx="78" cy="35" r="15" fill="#FF5D8F" />
                  <path d="M54 84 C54 58 102 58 102 84 Z" fill="#FF5D8F" />
                </svg>
              </div>
              <div style={styles.stripFooter}>
                <span style={styles.stripMark}>{boothName}</span>
                <span style={styles.stripNum} className="tabular-nums">02</span>
              </div>
            </div>

            {/* Front hero strip (own independent bobbing animation) */}
            <div className="idle-strip-front" style={styles.stripFront}>
              <div style={{ ...styles.stripFrame, background: "#FFCA3A" }}>
                <svg viewBox="0 0 140 96" style={styles.poseSvg}>
                  <circle cx="52" cy="40" r="18" fill="#13151F" />
                  <path d="M24 96 C24 65 80 65 80 96 Z" fill="#13151F" />
                  <circle cx="94" cy="45" r="15" fill="#FF5D8F" />
                  <path d="M68 96 C68 68 120 68 120 96 Z" fill="#FF5D8F" />
                  <path d="M104 20 L108 12 L112 20 L120 24 L112 28 L108 36 L104 28 L96 24 Z" fill="#F7F8FA" />
                </svg>
              </div>
              <div style={{ ...styles.stripFrame, background: "#FF5D8F" }}>
                <svg viewBox="0 0 140 96" style={styles.poseSvg}>
                  <circle cx="70" cy="38" r="19" fill="#13151F" />
                  <path d="M36 96 C36 62 104 62 104 96 Z" fill="#13151F" />
                  <rect x="96" y="22" width="16" height="16" rx="4" transform="rotate(14 104 30)" fill="#FFCA3A" />
                </svg>
              </div>
              <div style={{ ...styles.stripFrame, background: "#1C2030" }}>
                <svg viewBox="0 0 140 96" style={styles.poseSvg}>
                  <circle cx="54" cy="42" r="17" fill="#34D399" />
                  <path d="M26 96 C26 66 82 66 82 96 Z" fill="#34D399" />
                  <circle cx="92" cy="40" r="16" fill="#FFCA3A" />
                  <path d="M66 96 C66 65 118 65 118 96 Z" fill="#FFCA3A" />
                </svg>
              </div>
              <div style={styles.stripFooter}>
                <span style={styles.stripMark}>{boothName}</span>
                <span style={styles.stripNum} className="tabular-nums">01</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

const styles = {
  shell: {
    cursor: "pointer",
    position: "relative",
    overflow: "hidden",
  },
  brandBar: {
    width: "100%",
    maxWidth: 1120,
    margin: "0 auto",
    padding: "24px 24px 0",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  brandIdentity: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
  },
  brandLogo: {
    height: 40,
    maxWidth: 160,
    width: "auto",
    objectFit: "contain",
    display: "block",
    borderRadius: 8,
    flexShrink: 0,
  },
  wordmark: {
    fontFamily: "var(--font-display)",
    fontSize: 20,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    color: "var(--booth-paper)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  copyCol: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    textAlign: "left",
  },
  headline: {
    fontSize: "clamp(38px, 6.2vw, 66px)",
    lineHeight: 1.05,
    maxWidth: "12ch",
  },
  lead: {
    margin: "18px 0 0",
    fontSize: "clamp(15px, 1.8vw, 18px)",
    lineHeight: 1.6,
    color: "var(--booth-muted)",
    maxWidth: "42ch",
  },
  actionGroup: {
    marginTop: 32,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 16,
  },
  startBtn: {
    minHeight: 56,
    padding: "14px 30px",
    fontSize: 17,
    borderRadius: 14,
  },
  tapNote: {
    fontSize: 14,
    color: "var(--booth-muted)",
  },
  visualCol: {
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
    padding: "12px 0",
  },
  stripStage: {
    position: "relative",
    width: "min(340px, 84vw)",
    height: "min(450px, 62vh)",
    minHeight: 360,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  stripBack: {
    position: "absolute",
    width: 176,
    padding: "12px 12px 16px",
    background: "#E6E9F2",
    borderRadius: 10,
    boxShadow: "0 18px 40px rgba(0, 0, 0, 0.45)",
    display: "flex",
    flexDirection: "column",
    gap: 9,
  },
  stripFront: {
    position: "relative",
    zIndex: 2,
    width: 196,
    padding: "13px 13px 18px",
    background: "var(--booth-paper)",
    borderRadius: 10,
    boxShadow: "0 24px 54px rgba(0, 0, 0, 0.55)",
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  stripFrame: {
    width: "100%",
    aspectRatio: "4 / 3",
    borderRadius: 5,
    overflow: "hidden",
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "center",
  },
  poseSvg: {
    width: "100%",
    height: "100%",
    display: "block",
  },
  stripFooter: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 4,
    color: "var(--booth-ink-on-paper)",
  },
  stripMark: {
    fontFamily: "var(--font-display)",
    fontSize: 13,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    maxWidth: 124,
  },
  stripNum: {
    fontSize: 12,
    fontWeight: 600,
    color: "#5A627A",
  },
};
