import React, { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  renderComposition,
  drawStickers,
  canvasToDataUrl,
} from "../utils/compositor.js";
import BoothTopbar from "./BoothTopbar.jsx";
import {
  IconCheck,
  IconCopy,
  IconDownload,
  IconExternal,
  IconPrinter,
} from "./BoothIcons.jsx";
import { createLogger } from "../utils/logger.js";
import { layoutHasQrCode } from "../utils/layoutElements.js";

const log = createLogger("DigitalCopy");
const PREPARE_ENDPOINT = "/api/session/prepare";
const UPLOAD_ENDPOINT = "/api/upload";

export default function DigitalCopy({
  layout,
  background,
  chosenPhotos,
  stickers,
  allOriginalPhotos,
  rawPhotoItems,
  sessionUploader,
  boothName = "Photobox",
  kioskMode = false,
  onDone,
  onBack,
}) {
  const canvasRef = useRef(null);
  const [finalDataUrl, setFinalDataUrl] = useState(null);
  const [status, setStatus] = useState("rendering");
  const [storageResult, setStorageResult] = useState(null);
  const [shareUrl, setShareUrl] = useState(null);
  const [sessionName, setSessionName] = useState(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState(null);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  const preparedTokenRef = useRef(null);
  const rawPhotoItemsRef = useRef(rawPhotoItems);
  rawPhotoItemsRef.current = rawPhotoItems;
  const allOriginalPhotosRef = useRef(allOriginalPhotos);
  allOriginalPhotosRef.current = allOriginalPhotos;
  const layoutIdRef = useRef(layout?.id || null);
  layoutIdRef.current = layout?.id || null;

  useEffect(() => {
    let cancelled = false;
    async function run() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const startMs = Date.now();
      preparedTokenRef.current = null;

      let preShareUrl = null;
      if (sessionUploader) {
        const prepData = await sessionUploader.ensurePrepared();
        if (prepData?.sessionToken) {
          preparedTokenRef.current = prepData.sessionToken;
        }
        if (prepData?.shareUrl) {
          preShareUrl = prepData.shareUrl;
        }
        if (!cancelled && prepData?.sessionName) {
          setSessionName(prepData.sessionName);
        }
      } else if (layoutHasQrCode(layout)) {
        try {
          const prepRes = await fetch(PREPARE_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
          });
          if (prepRes.ok) {
            const prepData = await prepRes.json().catch(() => null);
            if (prepData?.sessionToken) {
              preparedTokenRef.current = prepData.sessionToken;
            }
            if (prepData?.shareUrl) {
              preShareUrl = prepData.shareUrl;
            }
            if (!cancelled && prepData?.sessionName) {
              setSessionName(prepData.sessionName);
            }
          }
        } catch (prepErr) {
          log.warn("Failed preparing Nextcloud share link before composite", {
            error: prepErr?.message,
          });
        }
      }

      if (cancelled) return;

      log.info("Rendering final high-resolution composition", {
        layoutId: layout?.id,
        width: layout?.canvasWidth,
        height: layout?.canvasHeight,
        photos: chosenPhotos?.length || 0,
        stickers: stickers?.length || 0,
        hasEmbeddedQrUrl: Boolean(preShareUrl),
      });
      await renderComposition(canvas, layout, background, chosenPhotos, {
        shareUrl: preShareUrl,
        boothName,
      });
      await drawStickers(canvas, stickers);
      const dataUrl = canvasToDataUrl(canvas, 0.95);
      log.info("Final composition rendered", {
        sizeKB: Math.round((dataUrl.length * 0.75) / 1024),
        durationMs: Date.now() - startMs,
      });
      if (!cancelled) {
        if (preShareUrl) setShareUrl(preShareUrl);
        setFinalDataUrl(dataUrl);
        setStatus("uploading");
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [layout, background, chosenPhotos, stickers, boothName, sessionUploader]);

  useEffect(() => {
    if (status !== "uploading" || !finalDataUrl) return;

    let cancelled = false;
    async function tryUpload() {
      const startMs = Date.now();

      if (sessionUploader) {
        await sessionUploader.waitForPendingUploads(8000);
        if (cancelled) return;
      }

      const activeItems =
        rawPhotoItemsRef.current || allOriginalPhotosRef.current || [];
      const fallbackOriginals = sessionUploader
        ? sessionUploader.getFallbackOriginals(activeItems)
        : allOriginalPhotosRef.current || [];
      const token =
        preparedTokenRef.current ||
        sessionUploader?.getPreparedInfo?.()?.sessionToken ||
        null;

      log.info("Uploading final session image to backend", {
        endpoint: UPLOAD_ENDPOINT,
        finalKB: Math.round((finalDataUrl.length * 0.75) / 1024),
        fallbackOriginals: fallbackOriginals.length,
        hasSessionToken: Boolean(token),
      });
      try {
        const res = await fetch(UPLOAD_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            finalImage: finalDataUrl,
            originalPhotos: fallbackOriginals,
            ...(token ? { sessionToken: token } : {}),
            ...(layoutIdRef.current ? { layoutId: layoutIdRef.current } : {}),
          }),
        });

        if (!res.ok) throw new Error(`Status server ${res.status}`);

        const text = await res.text();
        const data = text.trim() ? JSON.parse(text) : null;
        if (!data?.saved) throw new Error("Respons server tidak valid");
        sessionUploader?.markFinalUploaded?.();

        log.info("Session upload succeeded", {
          sessionName: data.sessionName,
          local: data.storage?.local,
          nextcloud: data.storage?.nextcloud,
          hasShareUrl: Boolean(data.shareUrl),
          durationMs: Date.now() - startMs,
        });

        if (!cancelled) {
          setStorageResult(data.storage);
          if (data?.sessionName) setSessionName(data.sessionName);
          if (data?.shareUrl) {
            setShareUrl(data.shareUrl);
            QRCode.toDataURL(data.shareUrl, {
              width: 240,
              margin: 2,
              color: { dark: "#13151F", light: "#FFFFFF" },
            })
              .then((qr) => {
                log.debug("QR code generated for share link");
                setQrCodeDataUrl(qr);
              })
              .catch((qrErr) => log.warn("Failed generating QR code", { error: qrErr?.message }));
          }
          setStatus("success");
        }
      } catch (err) {
        log.warn("Upload failed, falling back to local download", {
          error: err?.message,
          durationMs: Date.now() - startMs,
        });
        if (!cancelled) {
          setErrorMsg(err.message);
          setStatus("failed");
        }
      }
    }

    tryUpload();
    return () => {
      cancelled = true;
    };
  }, [status, finalDataUrl, sessionUploader]);

  const handleCopyLink = () => {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  };

  const handleDownloadFinal = () => {
    if (!finalDataUrl) return;
    const a = document.createElement("a");
    a.href = finalDataUrl;
    a.download = `${sessionName ? `${sessionName}.jpg` : `photobox-${Date.now()}-frame.jpg`}`;
    a.click();
  };

  const handleDownloadOriginals = () => {
    (allOriginalPhotos || []).forEach((photo, idx) => {
      const a = document.createElement("a");
      a.href = photo;
      a.download = `${sessionName ? `${sessionName} - Original ${idx + 1}.jpg` : `photobox-original-${idx + 1}.jpg`}`;
      a.click();
    });
  };

  return (
    <div className="booth-screen">
      <BoothTopbar
        currentStep={6}
        onBack={onBack}
        hideBackgroundStep={Boolean(
          layout?.frameOverlayUrl && layout?.useBackground === false
        )}
      />

      <canvas ref={canvasRef} style={{ display: "none" }} />

      <main className="booth-stage-narrow">
        <div>
          <h1 className="booth-heading" style={styles.title}>
            Hasil fotomu siap!
          </h1>
          <p className="booth-subcopy">
            {kioskMode
              ? "Pindai kode QR untuk simpan ke ponsel atau lanjut cetak fisik."
              : "Simpan ke ponsel, unduh langsung, atau lanjut cetak fisik."}
          </p>
        </div>

        <div className="booth-result-split">
          {/* Left: Finished Photo Strip Showcase */}
          <section style={styles.previewPanel}>
            {finalDataUrl ? (
              <img
                src={finalDataUrl}
                alt="Hasil akhir photobox"
                style={styles.previewImg}
              />
            ) : (
              <div style={styles.previewLoading}>Menyusun foto akhirmu…</div>
            )}
          </section>

          {/* Right: Sync Status, QR Code, Downloads, & Print CTA */}
          <section style={styles.actionsCol}>
            {status === "uploading" && (
              <div style={styles.statusCard}>
                <span style={styles.spinner} />
                <span>Menyimpan fotomu ke server…</span>
              </div>
            )}

            {shareUrl && (
              <div style={styles.qrCard} className="pop-badge">
                <div style={styles.qrHeader}>
                  <h2 className="booth-heading" style={styles.qrTitle}>
                    Pindai untuk simpan ke HP
                  </h2>
                  {sessionName && (
                    <span style={styles.sessionText}>{sessionName}</span>
                  )}
                </div>

                {qrCodeDataUrl && (
                  <div style={styles.qrPaper}>
                    <img
                      src={qrCodeDataUrl}
                      alt="QR Code salinan digital"
                      style={styles.qrImg}
                    />
                  </div>
                )}

                <div style={styles.linkRow}>
                  {kioskMode ? (
                    <div
                      style={styles.kioskUrlBox}
                      aria-label="Tautan salinan digital"
                    >
                      {shareUrl}
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        readOnly
                        value={shareUrl}
                        style={styles.linkInput}
                        onClick={(e) => e.target.select()}
                        aria-label="Tautan salinan digital"
                      />
                      <button
                        type="button"
                        className="booth-btn-secondary"
                        style={{
                          ...styles.linkActionBtn,
                          ...(copied ? styles.copiedBtn : {}),
                        }}
                        onClick={handleCopyLink}
                      >
                        {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                        <span>{copied ? "Tautan tersalin" : "Salin tautan"}</span>
                      </button>
                      <a
                        href={shareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="booth-btn-secondary"
                        style={styles.linkIconBtn}
                        aria-label="Buka tautan di tab baru"
                      >
                        <IconExternal size={16} />
                      </a>
                    </>
                  )}
                </div>
              </div>
            )}

            {status === "success" && (
              <div style={styles.infoPanel}>
                <div style={styles.statusOkRow}>
                  <span style={styles.okIcon}>
                    <IconCheck size={16} />
                  </span>
                  <span style={styles.statusOkText}>
                    {kioskMode
                      ? "Tersimpan, Pindai kode QR untuk menyimpan di perangkatmu"
                      : storageResult?.nextcloud
                      ? "Tersimpan di Nextcloud dan arsip lokal."
                      : "Tersimpan di arsip lokal server."}
                  </span>
                </div>

                {!kioskMode && (
                  <div style={styles.downloadRow}>
                    <button
                      type="button"
                      className="booth-btn-secondary"
                      style={{ flex: 1 }}
                      onClick={handleDownloadFinal}
                    >
                      <IconDownload size={16} />
                      <span>Unduh foto</span>
                    </button>
                    {allOriginalPhotos?.length > 0 && (
                      <button
                        type="button"
                        className="booth-btn-secondary"
                        style={{ flex: 1 }}
                        onClick={handleDownloadOriginals}
                      >
                        <IconDownload size={16} />
                        <span>Unduh {allOriginalPhotos.length} foto asli</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {status === "failed" && (
              <div style={styles.failedPanel}>
                <p style={styles.failedText}>
                  {kioskMode
                    ? `Koneksi ke server penyimpanan gagal${
                        errorMsg ? ` (${errorMsg})` : ""
                      }. Silakan hubungi petugas atau lanjut cetak fisik.`
                    : `Koneksi ke server penyimpanan gagal${
                        errorMsg ? ` (${errorMsg})` : ""
                      }. Unduh langsung ke perangkat supaya fotomu tetap aman:`}
                </p>
                {!kioskMode && (
                  <div style={styles.downloadRow}>
                    <button
                      type="button"
                      className="booth-btn-secondary"
                      style={{ flex: 1 }}
                      onClick={handleDownloadFinal}
                    >
                      <IconDownload size={16} />
                      <span>Unduh foto</span>
                    </button>
                    {allOriginalPhotos?.length > 0 && (
                      <button
                        type="button"
                        className="booth-btn-secondary"
                        style={{ flex: 1 }}
                        onClick={handleDownloadOriginals}
                      >
                        <IconDownload size={16} />
                        <span>Unduh {allOriginalPhotos.length} foto asli</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              className="booth-btn-primary"
              style={{ width: "100%" }}
              disabled={!finalDataUrl}
              onClick={() => onDone(finalDataUrl, shareUrl, sessionName)}
            >
              <IconPrinter size={18} />
              <span>Lanjut cetak</span>
            </button>
          </section>
        </div>
      </main>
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
    padding: 20,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 280,
  },
  previewImg: {
    maxWidth: "100%",
    maxHeight: "62vh",
    width: "auto",
    height: "auto",
    borderRadius: 8,
    boxShadow: "0 16px 40px rgba(0, 0, 0, 0.5)",
    display: "block",
  },
  previewLoading: {
    fontSize: 14,
    color: "var(--booth-muted)",
  },
  actionsCol: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  statusCard: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: "14px 16px",
    borderRadius: 14,
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    fontSize: 14,
    color: "var(--booth-paper)",
  },
  spinner: {
    width: 16,
    height: 16,
    borderRadius: "50%",
    border: "2.5px solid var(--booth-border-strong)",
    borderTopColor: "var(--booth-accent)",
    display: "inline-block",
    animation: "spin 0.8s linear infinite",
    flexShrink: 0,
  },
  qrCard: {
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 18,
    padding: 18,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 14,
  },
  qrHeader: {
    width: "100%",
    display: "flex",
    flexDirection: "column",
    gap: 2,
    textAlign: "center",
  },
  qrTitle: {
    fontSize: 18,
  },
  sessionText: {
    fontSize: 13,
    color: "var(--booth-muted)",
  },
  qrPaper: {
    padding: 10,
    borderRadius: 12,
    background: "#FFFFFF",
  },
  qrImg: {
    width: 172,
    height: 172,
    display: "block",
  },
  linkRow: {
    width: "100%",
    display: "flex",
    gap: 8,
    flexWrap: "wrap",
  },
  linkInput: {
    flex: "1 1 160px",
    minHeight: 42,
    padding: "0 12px",
    borderRadius: 10,
    border: "1px solid var(--booth-border-strong)",
    background: "var(--booth-canvas)",
    color: "var(--booth-muted)",
    fontSize: 13,
    outline: "none",
  },
  kioskUrlBox: {
    flex: "1 1 100%",
    width: "100%",
    minHeight: 42,
    padding: "10px 12px",
    borderRadius: 10,
    border: "1px solid var(--booth-border-strong)",
    background: "var(--booth-canvas)",
    color: "var(--booth-muted)",
    fontSize: 13,
    lineHeight: 1.4,
    textAlign: "center",
    wordBreak: "break-all",
    pointerEvents: "none",
    userSelect: "none",
    cursor: "default",
  },
  linkActionBtn: {
    minHeight: 42,
    padding: "0 14px",
    fontSize: 13,
  },
  copiedBtn: {
    borderColor: "var(--booth-mint)",
    color: "var(--booth-mint)",
  },
  linkIconBtn: {
    minHeight: 42,
    width: 42,
    padding: 0,
  },
  infoPanel: {
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 16,
    padding: 16,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  statusOkRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  okIcon: {
    width: 26,
    height: 26,
    borderRadius: "50%",
    background: "rgba(52, 211, 153, 0.16)",
    color: "var(--booth-mint)",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  statusOkText: {
    fontSize: 14,
    color: "var(--booth-paper)",
    fontWeight: 500,
  },
  downloadRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: 10,
  },
  failedPanel: {
    background: "rgba(255, 93, 143, 0.1)",
    border: "1px solid rgba(255, 93, 143, 0.4)",
    borderRadius: 16,
    padding: 16,
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },
  failedText: {
    margin: 0,
    fontSize: 14,
    color: "var(--booth-paper)",
    lineHeight: 1.5,
  },
};
