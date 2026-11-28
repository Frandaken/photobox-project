import React from "react";
import { IconCamera } from "./BoothIcons.jsx";
import PWAInstallButton from "./PWAInstallButton.jsx";
import IdleBubblesCanvas from "./IdleBubblesCanvas.jsx";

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
      <IdleBubblesCanvas />

      {/* Quiet brand bar */}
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

      {/* Split Hero Stage — single reveal, quiet left column, one bold physical anchor on right */}
      <div className="booth-idle-grid hero-reveal" style={styles.stageLayer}>
        {/* Left: Quiet, direct invitation and single action */}
        <section style={styles.copyCol}>
          <h1 className="booth-heading" style={styles.headline}>
            Siap gaya di depan kamera?
          </h1>
          <p style={styles.lead}>
            Pilih frame favoritmu, jepret pose terbaik, tambah stiker seru, lalu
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

        {/* Right: Single bold focal point — physical photobox print dispenser slot + 3-strip fanned print spread */}
        <section style={styles.visualCol} aria-hidden="true">
          <div style={styles.dispenserStage}>
            {/* Physical recessed print slot housing */}
            <div style={styles.slotHousing}>
              <div style={styles.slotBevel}>
                <div style={styles.slotAperture} />
              </div>
              <div style={styles.slotIndicatorRow}>
                <span style={styles.slotIndicatorDot} />
                <span style={styles.slotCaption}>Hasil cetak</span>
              </div>
            </div>

            {/* 3-strip fanned spread emerging below the dispenser slot */}
            <div style={styles.stripFan}>
              {/* Back-left strip (cool palette) */}
              <div style={styles.stripLeft}>
                <div style={{ ...styles.stripFrame, background: "#38BDF8" }}>
                  <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                    <circle cx="44" cy="36" r="15" fill="#13151F" />
                    <path d="M20 84 C20 58 68 58 68 84 Z" fill="#13151F" />
                    <circle cx="80" cy="40" r="13" fill="#FFCA3A" />
                    <path d="M60 84 C60 62 100 62 100 84 Z" fill="#FFCA3A" />
                  </svg>
                </div>
                <div style={{ ...styles.stripFrame, background: "#A78BFA" }}>
                  <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                    <circle cx="60" cy="34" r="16" fill="#13151F" />
                    <path d="M32 84 C32 56 88 56 88 84 Z" fill="#13151F" />
                    <circle cx="86" cy="24" r="6.5" fill="#F7F8FA" />
                  </svg>
                </div>
                <div style={{ ...styles.stripFrame, background: "#34D399" }}>
                  <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                    <circle cx="45" cy="38" r="14" fill="#13151F" />
                    <path d="M22 84 C22 60 68 60 68 84 Z" fill="#13151F" />
                    <circle cx="78" cy="35" r="15" fill="#FF5D8F" />
                    <path d="M54 84 C54 58 102 58 102 84 Z" fill="#FF5D8F" />
                  </svg>
                </div>
                <div style={styles.stripFooter}>
                  <span style={styles.stripMark}>{boothName}</span>
                </div>
              </div>

              {/* Back-right strip (warm/playful palette) */}
              <div style={styles.stripRight}>
                <div style={{ ...styles.stripFrame, background: "#FF5D8F" }}>
                  <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                    <circle cx="60" cy="35" r="16" fill="#13151F" />
                    <path d="M32 84 C32 56 88 56 88 84 Z" fill="#13151F" />
                    <path
                      d="M88 18 L91 12 L94 18 L100 21 L94 24 L91 30 L88 24 L82 21 Z"
                      fill="#FFCA3A"
                    />
                  </svg>
                </div>
                <div style={{ ...styles.stripFrame, background: "#1C2030" }}>
                  <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                    <circle cx="44" cy="38" r="14" fill="#34D399" />
                    <path d="M20 84 C20 60 68 60 68 84 Z" fill="#34D399" />
                    <circle cx="78" cy="36" r="14" fill="#FFCA3A" />
                    <path d="M56 84 C56 60 100 60 100 84 Z" fill="#FFCA3A" />
                  </svg>
                </div>
                <div style={{ ...styles.stripFrame, background: "#FFCA3A" }}>
                  <svg viewBox="0 0 120 84" style={styles.poseSvg}>
                    <circle cx="60" cy="37" r="16" fill="#13151F" />
                    <path d="M32 84 C32 58 88 58 88 84 Z" fill="#13151F" />
                    <circle cx="34" cy="24" r="6" fill="#FF5D8F" />
                  </svg>
                </div>
                <div style={styles.stripFooter}>
                  <span style={styles.stripMark}>{boothName}</span>
                </div>
              </div>

              {/* Center hero photo strip with applied stickers on the print itself */}
              <div style={styles.stripCenter}>
                <div style={{ ...styles.stripFrame, background: "#FFCA3A" }}>
                  <svg viewBox="0 0 140 96" style={styles.poseSvg}>
                    <circle cx="52" cy="40" r="18" fill="#13151F" />
                    <path d="M24 96 C24 65 80 65 80 96 Z" fill="#13151F" />
                    <circle cx="94" cy="45" r="15" fill="#FF5D8F" />
                    <path d="M68 96 C68 68 120 68 120 96 Z" fill="#FF5D8F" />
                    <path
                      d="M104 20 L108 12 L112 20 L120 24 L112 28 L108 36 L104 28 L96 24 Z"
                      fill="#F7F8FA"
                    />
                  </svg>
                </div>
                <div style={{ ...styles.stripFrame, background: "#FF5D8F" }}>
                  <svg viewBox="0 0 140 96" style={styles.poseSvg}>
                    <circle cx="70" cy="38" r="19" fill="#13151F" />
                    <path d="M36 96 C36 62 104 62 104 96 Z" fill="#13151F" />
                    <rect
                      x="96"
                      y="22"
                      width="16"
                      height="16"
                      rx="4"
                      transform="rotate(14 104 30)"
                      fill="#FFCA3A"
                    />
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

                {/* Real photobooth stickers stuck right onto the printed strip */}
                <svg
                  viewBox="0 0 36 36"
                  style={styles.stripStickerStar}
                  fill="none"
                >
                  <path
                    d="M18 2 L22 13 L34 14 L25 22 L27 34 L18 28 L9 34 L11 22 L2 14 L14 13 Z"
                    fill="#FFCA3A"
                    stroke="#13151F"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                </svg>
                <svg
                  viewBox="0 0 36 36"
                  style={styles.stripStickerHeart}
                  fill="none"
                >
                  <path
                    d="M18 31 C8 23 3 17 3 11 C3 6.5 6.5 3 11 3 C14.2 3 16.8 5 18 7.5 C19.2 5 21.8 3 25 3 C29.5 3 33 6.5 33 11 C33 17 28 23 18 31 Z"
                    fill="#FF5D8F"
                    stroke="#13151F"
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                </svg>

                <div style={styles.stripFooter}>
                  <span style={styles.stripMark}>{boothName}</span>
                </div>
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
    /* Subtle dark photobox velvet curtain pleat texture (painted once, 0% idle GPU) */
    backgroundColor: "var(--booth-canvas)",
    backgroundImage:
      "repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.018) 0px, rgba(255, 255, 255, 0.018) 2px, transparent 2px, transparent 44px)",
  },
  brandBar: {
    position: "relative",
    zIndex: 1,
    width: "100%",
    maxWidth: 1120,
    margin: "0 auto",
    padding: "24px 24px 0",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  stageLayer: {
    position: "relative",
    zIndex: 1,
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
    padding: "8px 0",
  },
  dispenserStage: {
    position: "relative",
    width: "min(410px, 90vw)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
  },
  slotHousing: {
    width: "100%",
    maxWidth: 340,
    padding: "12px 16px 10px",
    borderRadius: 16,
    background: "var(--booth-surface)",
    border: "1.5px solid var(--booth-border-strong)",
    boxShadow: "0 8px 18px rgba(0, 0, 0, 0.36)",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    position: "relative",
    zIndex: 5,
  },
  slotBevel: {
    width: "100%",
    padding: 5,
    borderRadius: 10,
    background: "#0B0D14",
    border: "1px solid var(--booth-border)",
  },
  slotAperture: {
    width: "100%",
    height: 10,
    borderRadius: 5,
    background: "#05060A",
    borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
  },
  slotIndicatorRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 2px",
  },
  slotIndicatorDot: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "var(--booth-mint)",
  },
  slotCaption: {
    fontSize: 12,
    fontWeight: 600,
    color: "var(--booth-muted)",
  },
  stripFan: {
    position: "relative",
    width: "100%",
    height: 418,
    marginTop: -12,
    display: "flex",
    justifyContent: "center",
    alignItems: "flex-start",
  },
  stripLeft: {
    position: "absolute",
    top: 22,
    left: "50%",
    width: 158,
    padding: "10px 10px 14px",
    background: "#DCE1ED",
    borderRadius: 8,
    boxShadow: "0 8px 16px rgba(0, 0, 0, 0.36)",
    transform: "translateX(-124%) rotate(-9deg)",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    zIndex: 1,
  },
  stripRight: {
    position: "absolute",
    top: 26,
    left: "50%",
    width: 158,
    padding: "10px 10px 14px",
    background: "#E8ECF4",
    borderRadius: 8,
    boxShadow: "0 8px 16px rgba(0, 0, 0, 0.36)",
    transform: "translateX(24%) rotate(8deg)",
    display: "flex",
    flexDirection: "column",
    gap: 8,
    zIndex: 2,
  },
  stripCenter: {
    position: "relative",
    marginTop: 6,
    width: 186,
    padding: "12px 12px 16px",
    background: "var(--booth-paper)",
    borderRadius: 9,
    boxShadow: "0 12px 24px rgba(0, 0, 0, 0.46)",
    transform: "rotate(-2deg)",
    display: "flex",
    flexDirection: "column",
    gap: 9,
    zIndex: 3,
  },
  stripFrame: {
    width: "100%",
    aspectRatio: "4 / 3",
    borderRadius: 4,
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
  stripStickerStar: {
    position: "absolute",
    top: 86,
    right: -13,
    width: 32,
    height: 32,
    transform: "rotate(12deg)",
    pointerEvents: "none",
  },
  stripStickerHeart: {
    position: "absolute",
    bottom: 66,
    left: -13,
    width: 30,
    height: 30,
    transform: "rotate(-14deg)",
    pointerEvents: "none",
  },
  stripFooter: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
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
    maxWidth: 140,
  },
};
