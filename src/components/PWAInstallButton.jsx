import React, { useState } from "react";
import { usePWAInstall } from "../hooks/usePWAInstall.js";
import { IconDownload, IconClose } from "./BoothIcons.jsx";

/**
 * PWAInstallButton
 * Tombol pemasangan aplikasi Photobox ke kiosk / layar utama.
 * Otomatis sembunyi jika sudah berjalan dalam mode standalone (terpasang).
 */
export default function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        className="booth-btn-secondary"
        style={styles.installBtn}
        onClick={(e) => {
          e.stopPropagation();
          install();
        }}
      >
        <IconDownload size={16} />
        <span>Pasang di Kiosk</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          className="booth-btn-secondary"
          style={styles.installBtn}
          onClick={(e) => {
            e.stopPropagation();
            setShowIOSGuide(true);
          }}
        >
          <IconDownload size={16} />
          <span>Pasang di iOS</span>
        </button>

        {showIOSGuide && (
          <div
            style={styles.backdrop}
            onClick={(e) => {
              e.stopPropagation();
              setShowIOSGuide(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Panduan pasang Photobox di iOS"
          >
            <div
              style={styles.modal}
              onClick={(e) => e.stopPropagation()}
            >
              <div style={styles.modalHeader}>
                <h2 style={styles.modalTitle}>Pasang di iPhone / iPad</h2>
                <button
                  type="button"
                  style={styles.closeBtn}
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Tutup panduan"
                >
                  <IconClose size={18} />
                </button>
              </div>
              <ol style={styles.steps}>
                <li>
                  Ketuk tombol <strong>Bagikan (Share)</strong> di bilah bawah
                  Safari.
                </li>
                <li>
                  Gulir ke bawah lalu pilih{" "}
                  <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
                </li>
                <li>
                  Ketuk <strong>Tambah</strong> untuk membuka Photobox dalam
                  mode layar penuh kiosk.
                </li>
              </ol>
              <button
                type="button"
                className="booth-btn-primary"
                style={{ width: "100%", minHeight: 44 }}
                onClick={() => setShowIOSGuide(false)}
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

const styles = {
  installBtn: {
    minHeight: 40,
    padding: "6px 14px",
    fontSize: 13,
    borderRadius: 10,
  },
  backdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 9999,
    background: "rgba(10, 12, 18, 0.78)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    cursor: "default",
  },
  modal: {
    width: "100%",
    maxWidth: 380,
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border-strong)",
    borderRadius: 18,
    padding: 22,
    boxShadow: "0 24px 60px rgba(0, 0, 0, 0.6)",
    textAlign: "left",
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  modalHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  modalTitle: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: 19,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    border: "1px solid var(--booth-border)",
    background: "transparent",
    color: "var(--booth-muted)",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
  },
  steps: {
    margin: 0,
    paddingLeft: 20,
    display: "flex",
    flexDirection: "column",
    gap: 10,
    fontSize: 14,
    lineHeight: 1.5,
    color: "var(--booth-muted)",
  },
};
