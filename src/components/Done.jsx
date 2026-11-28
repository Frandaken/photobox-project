import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { IconCheck, IconCopy, IconPrinter } from "./BoothIcons.jsx";

/**
 * Done
 * Layar akhir setelah foto tersimpan: cetak fisik, pindai QR, atau mulai sesi baru.
 */
export default function Done({
  finalDataUrl,
  shareUrl,
  sessionName,
  kioskMode = false,
  onPrint,
  onFinish,
}) {
  const [countdown, setCountdown] = useState(30);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (shareUrl) {
      QRCode.toDataURL(shareUrl, {
        width: 180,
        margin: 2,
        color: { dark: "#13151F", light: "#FFFFFF" },
      })
        .then((url) => setQrCodeDataUrl(url))
        .catch((err) => console.warn("Gagal membuat QR Code di Done:", err));
    }
  }, [shareUrl]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          onFinish();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [onFinish]);

  const handleCopy = () => {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  return (
    <>
      <main className="booth-screen no-print" style={styles.wrap}>
        <div style={styles.card}>
          <div style={styles.checkBadge} className="pop-badge">
            <IconCheck size={28} />
          </div>

          <h1 className="booth-heading" style={styles.title}>
            Fotomu sudah tersimpan!
          </h1>
          <p style={styles.desc}>
            Langsung cetak sekarang atau pindai QR di bawah untuk simpan ke ponselmu.
          </p>

          {shareUrl && (
            <div style={styles.qrBlock}>
              {sessionName && (
                <span style={styles.sessionText}>{sessionName}</span>
              )}
              {qrCodeDataUrl && (
                <div style={styles.qrPaper}>
                  <img
                    src={qrCodeDataUrl}
                    alt="QR Code salinan foto"
                    style={styles.qrImg}
                  />
                </div>
              )}
              {!kioskMode && (
                <button
                  type="button"
                  className="booth-btn-secondary"
                  style={{
                    ...styles.copyBtn,
                    ...(copied ? styles.copyBtnDone : {}),
                  }}
                  onClick={handleCopy}
                >
                  {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                  <span>{copied ? "Tautan tersalin" : "Salin tautan"}</span>
                </button>
              )}
            </div>
          )}

          <div style={styles.actionStack}>
            <button
              type="button"
              className="booth-btn-primary"
              style={{ width: "100%" }}
              onClick={onPrint}
              disabled={!finalDataUrl}
            >
              <IconPrinter size={18} />
              <span>Cetak sekarang</span>
            </button>
            <button
              type="button"
              className="booth-btn-secondary"
              style={{ width: "100%" }}
              onClick={onFinish}
            >
              Mulai sesi baru
            </button>
          </div>

          <p style={styles.resetHint} className="tabular-nums">
            Kembali ke layar awal otomatis dalam {countdown} detik
          </p>
        </div>
      </main>

      {finalDataUrl && (
        <img
          src={finalDataUrl}
          alt="Hasil cetak photobox"
          className="print-area"
        />
      )}
    </>
  );
}

const styles = {
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    padding: "28px 20px",
  },
  card: {
    width: "100%",
    maxWidth: 460,
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 22,
    padding: "32px 24px 26px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
  },
  checkBadge: {
    width: 60,
    height: 60,
    borderRadius: "50%",
    background: "rgba(52, 211, 153, 0.16)",
    color: "var(--booth-mint)",
    border: "1.5px solid rgba(52, 211, 153, 0.45)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: "clamp(24px, 4vw, 30px)",
    marginBottom: 8,
  },
  desc: {
    margin: "0 0 22px",
    fontSize: 15,
    color: "var(--booth-muted)",
    lineHeight: 1.55,
    maxWidth: "34ch",
  },
  qrBlock: {
    width: "100%",
    padding: "16px",
    borderRadius: 16,
    background: "var(--booth-canvas)",
    border: "1px solid var(--booth-border)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 12,
    marginBottom: 20,
  },
  sessionText: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--booth-muted)",
  },
  qrPaper: {
    padding: 8,
    borderRadius: 10,
    background: "#FFFFFF",
  },
  qrImg: {
    width: 156,
    height: 156,
    display: "block",
  },
  copyBtn: {
    minHeight: 40,
    padding: "0 16px",
    fontSize: 13,
  },
  copyBtnDone: {
    borderColor: "var(--booth-mint)",
    color: "var(--booth-mint)",
  },
  actionStack: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  resetHint: {
    margin: "16px 0 0",
    fontSize: 13,
    color: "var(--booth-muted)",
  },
};
