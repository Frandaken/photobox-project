import React, { useEffect, useRef, useState, useCallback } from "react";
import BoothTopbar from "./BoothTopbar.jsx";
import {
  IconCamera,
  IconClose,
  IconFlipCamera,
  IconImagePlus,
  IconUpload,
} from "./BoothIcons.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("PhotoSession");

const SHUTTER_TRIGGER_KEYS = new Set([
  " ",
  "Spacebar",
  "Enter",
  "F13",
  "PageDown",
  "PageUp",
  "AudioVolumeUp",
  "VolumeUp",
  "Camera",
  "MediaPlayPause",
]);

const SHUTTER_TRIGGER_CODES = new Set([
  "Space",
  "Enter",
  "NumpadEnter",
  "F13",
  "PageDown",
  "PageUp",
  "AudioVolumeUp",
  "VolumeUp",
]);

const REMOTE_SHUTTER_DEBOUNCE_MS = 250;

function isEditableElement(el) {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return false;
}

function hasOpenModalDialog() {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

/**
 * Sound synthesis helper using Web Audio API (zero external assets, works offline).
 */
function playBeep(freq = 600, duration = 0.08) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {}
}

export default function PhotoSession({
  requiredShots = 3,
  maxPhotos = 15,
  photos: controlledPhotos,
  initialPhotos = [],
  onAddPhoto,
  onDeletePhoto,
  hideBackgroundStep = false,
  kioskMode = false,
  shutterDisabled = false,
  onFinish,
  onBack,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const streamRef = useRef(null);
  const timerIntervalRef = useRef(null);

  const isControlled = Array.isArray(controlledPhotos);
  const [localPhotos, setLocalPhotos] = useState(() =>
    Array.isArray(initialPhotos) ? [...initialPhotos] : []
  );
  const photos = isControlled ? controlledPhotos : localPhotos;
  const [facingMode, setFacingMode] = useState("user");
  const [hasMultipleCams, setHasMultipleCams] = useState(false);
  const [error, setError] = useState(null);
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState(false);

  // Timer configuration: 0 (Mati), 3, 5, 10 detik
  const [timerDuration, setTimerDuration] = useState(0);
  const [countdown, setCountdown] = useState(null);

  const normalizedMaxPhotos =
    Number.isFinite(Number(maxPhotos)) && Number(maxPhotos) >= 0
      ? Math.floor(Number(maxPhotos))
      : 15;
  const hasPhotoLimit = normalizedMaxPhotos > 0;
  const isLimitReached = hasPhotoLimit && photos.length >= normalizedMaxPhotos;

  const appendPhoto = useCallback(
    (dataUrl) => {
      if (!dataUrl) return;
      if (onAddPhoto) {
        onAddPhoto(dataUrl);
        return;
      }
      setLocalPhotos((prev) => {
        if (hasPhotoLimit && prev.length >= normalizedMaxPhotos) return prev;
        return [...prev, dataUrl];
      });
    },
    [onAddPhoto, hasPhotoLimit, normalizedMaxPhotos]
  );

  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          const cams = devices.filter((d) => d.kind === "videoinput");
          setHasMultipleCams(cams.length > 1);
        })
        .catch(() => {});
    }
  }, []);

  const stopCurrentStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode) => {
      setError(null);
      setReady(false);
      stopCurrentStream();

      log.info("Starting camera", {
        facingMode: mode,
        isSecureContext: typeof window !== "undefined" ? window.isSecureContext : null,
        origin: typeof window !== "undefined" ? window.location.origin : null,
      });

      const isHttpInsecure =
        typeof window !== "undefined" &&
        !window.isSecureContext &&
        window.location.hostname !== "localhost" &&
        window.location.hostname !== "127.0.0.1";

      if (isHttpInsecure || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        log.warn("Camera blocked or unsupported", {
          isHttpInsecure,
          hasMediaDevices: Boolean(navigator.mediaDevices),
        });
        setError(
          isHttpInsecure
            ? `Browser memblokir kamera karena halaman dibuka lewat HTTP (${window.location.origin}). Gunakan HTTPS, localhost, atau aktifkan izin origin di Chrome.`
            : kioskMode
            ? "Browser ini belum mendukung akses kamera langsung. Silakan periksa sambungan kamera."
            : "Browser ini belum mendukung akses kamera langsung. Kamu tetap bisa unggah foto dari perangkat."
        );
        return;
      }

      try {
        const attempts = [
          {
            video: {
              facingMode: mode,
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          },
          {
            video: {
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          },
          { video: true, audio: false },
        ];

        let stream = null;
        let lastErr = null;

        for (let idx = 0; idx < attempts.length; idx++) {
          const constraint = attempts[idx];
          try {
            log.debug(`Trying getUserMedia tier ${idx + 1}/${attempts.length}`, constraint);
            stream = await navigator.mediaDevices.getUserMedia(constraint);
            if (stream) {
              const track = stream.getVideoTracks()[0];
              log.info(`Camera stream acquired on tier ${idx + 1}`, {
                label: track?.label,
                settings: track?.getSettings?.(),
              });
              break;
            }
          } catch (attemptErr) {
            lastErr = attemptErr;
            log.warn(`Camera tier ${idx + 1} failed`, {
              name: attemptErr?.name,
              message: attemptErr?.message,
            });
            if (
              attemptErr?.name === "NotAllowedError" ||
              attemptErr?.name === "SecurityError"
            ) {
              break;
            }
          }
        }

        if (!stream) {
          throw lastErr || new Error("Gagal memulai stream kamera");
        }

        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          video.muted = true;
          video.defaultMuted = true;
          video.playsInline = true;

          video.onloadedmetadata = () => {
            log.debug("Video metadata loaded", {
              width: video.videoWidth,
              height: video.videoHeight,
            });
            video
              .play()
              .then(() => {
                log.info("Camera preview playing");
                setReady(true);
              })
              .catch((playErr) => {
                log.warn("Video play promise rejected", { error: playErr?.message });
                setReady(true);
              });
          };
        }
      } catch (err) {
        log.error("Camera initialization failed", {
          name: err?.name,
          message: err?.message,
        });
        const isNotAllowed =
          err?.name === "NotAllowedError" ||
          err?.name === "SecurityError" ||
          err?.message?.includes("not allowed");

        if (isNotAllowed) {
          setError(
            isHttpInsecure
              ? `Browser memblokir kamera karena dibuka lewat HTTP (${window.location.origin}). Buka via HTTPS atau aktifkan flag browser di bawah.`
              : "Izin kamera masih diblokir. Klik ikon gembok di address bar browser lalu izinkan kamera, kemudian coba lagi."
          );
        } else if (
          err?.name === "NotFoundError" ||
          err?.name === "DevicesNotFoundError"
        ) {
          setError(
            "Kamera tidak terdeteksi. Sambungkan webcam atau kamera USB ke perangkat lalu coba lagi."
          );
        } else if (
          err?.name === "NotReadableError" ||
          err?.name === "TrackStartError"
        ) {
          setError(
            "Kamera sedang dipakai aplikasi lain (OBS, Zoom, atau tab lain). Tutup aplikasi tersebut lalu coba lagi."
          );
        } else {
          setError(
            `Kamera gagal dibuka (${err?.name || "Error"}: ${
              err?.message || "periksa koneksi perangkat"
            }).`
          );
        }
      }
    },
    [stopCurrentStream, kioskMode]
  );

  useEffect(() => {
    startCamera(facingMode);
    return () => {
      stopCurrentStream();
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [facingMode, startCamera, stopCurrentStream]);

  const handleCapture = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !ready || isLimitReached) return;

    playBeep(880, 0.12);

    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;

    const ctx = canvas.getContext("2d");
    ctx.save();
    if (facingMode === "user") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    appendPhoto(dataUrl);

    setFlash(true);
    setTimeout(() => setFlash(false), 160);
  }, [ready, facingMode, isLimitReached, appendPhoto]);

  const lastRemoteTriggerRef = useRef(0);

  const handleShutterClick = useCallback(() => {
    if (!ready || countdown !== null || isLimitReached) return;

    if (timerDuration === 0) {
      handleCapture();
      return;
    }

    let remaining = timerDuration;
    setCountdown(remaining);
    playBeep(520, 0.08);

    timerIntervalRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdown(remaining);
        playBeep(520, 0.08);
      } else {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
        setCountdown(null);
        handleCapture();
      }
    }, 1000);
  }, [ready, countdown, isLimitReached, timerDuration, handleCapture]);

  const handleCancelCountdown = useCallback(() => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    setCountdown(null);
  }, []);

  const triggerRemoteShutter = useCallback(
    (source) => {
      if (shutterDisabled || hasOpenModalDialog()) return false;
      const now = Date.now();
      if (now - lastRemoteTriggerRef.current < REMOTE_SHUTTER_DEBOUNCE_MS) {
        return false;
      }
      if (!ready || countdown !== null || isLimitReached) return false;

      lastRemoteTriggerRef.current = now;
      window.dispatchEvent(new Event("booth-activity"));
      log.info("Triggered camera shutter via remote input", { source });
      handleShutterClick();
      return true;
    },
    [shutterDisabled, ready, countdown, isLimitReached, handleShutterClick]
  );

  // Wired remote shutter support: USB HID keyboards, foot pedals, presentation clickers,
  // 3.5mm volume-up selfie shutters, and custom microcontroller switches
  useEffect(() => {
    if (shutterDisabled) return;

    const handleKeyDown = (e) => {
      if (e.defaultPrevented || e.repeat) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (hasOpenModalDialog()) return;
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
        return;
      }

      if (e.key === "Escape" && countdown !== null) {
        e.preventDefault();
        handleCancelCountdown();
        return;
      }

      const isShutterKey =
        SHUTTER_TRIGGER_KEYS.has(e.key) || SHUTTER_TRIGGER_CODES.has(e.code);
      if (!isShutterKey) return;

      e.preventDefault();
      triggerRemoteShutter(`key:${e.code || e.key}`);
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [shutterDisabled, countdown, handleCancelCountdown, triggerRemoteShutter]);

  // Wired USB arcade encoder / Gamepad API button support (polls only when a gamepad is connected)
  useEffect(() => {
    if (shutterDisabled || typeof navigator === "undefined" || !navigator.getGamepads) {
      return;
    }

    let rafId = null;
    const prevPressedByPad = new Map();

    const hasConnectedGamepad = () => {
      try {
        const pads = navigator.getGamepads();
        if (!pads) return false;
        for (let i = 0; i < pads.length; i++) {
          if (pads[i] && pads[i].connected) return true;
        }
      } catch {}
      return false;
    };

    const pollGamepads = () => {
      try {
        const pads = navigator.getGamepads() || [];
        let anyConnected = false;

        for (let i = 0; i < pads.length; i++) {
          const pad = pads[i];
          if (!pad || !pad.connected) {
            prevPressedByPad.delete(i);
            continue;
          }
          anyConnected = true;
          const prevStates = prevPressedByPad.get(i) || [];
          const nextStates = [];
          let newlyPressedIndex = -1;

          for (let b = 0; b < pad.buttons.length; b++) {
            const btn = pad.buttons[b];
            const pressed = Boolean(btn && (btn.pressed || btn.value > 0.5));
            nextStates[b] = pressed;
            if (pressed && !prevStates[b] && newlyPressedIndex === -1) {
              newlyPressedIndex = b;
            }
          }

          prevPressedByPad.set(i, nextStates);

          if (newlyPressedIndex !== -1) {
            window.dispatchEvent(new Event("booth-activity"));
            triggerRemoteShutter(`gamepad:${i}:btn${newlyPressedIndex}`);
          }
        }

        if (anyConnected) {
          rafId = window.requestAnimationFrame(pollGamepads);
        } else {
          rafId = null;
        }
      } catch {
        rafId = null;
      }
    };

    const startPolling = () => {
      if (rafId === null && hasConnectedGamepad()) {
        rafId = window.requestAnimationFrame(pollGamepads);
      }
    };

    const handleDisconnected = (e) => {
      if (e?.gamepad) {
        prevPressedByPad.delete(e.gamepad.index);
      }
    };

    startPolling();
    window.addEventListener("gamepadconnected", startPolling);
    window.addEventListener("gamepaddisconnected", handleDisconnected);

    return () => {
      window.removeEventListener("gamepadconnected", startPolling);
      window.removeEventListener("gamepaddisconnected", handleDisconnected);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [shutterDisabled, triggerRemoteShutter]);

  const handleFileUpload = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || isLimitReached) {
      e.target.value = "";
      return;
    }

    const remainingCap = hasPhotoLimit
      ? Math.max(0, normalizedMaxPhotos - photos.length)
      : files.length;
    const filesToRead = files.slice(0, remainingCap);

    filesToRead.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const dataUrl = event.target?.result;
        if (typeof dataUrl === "string" && dataUrl) {
          appendPhoto(dataUrl);
        }
      };
      reader.readAsDataURL(file);
    });

    e.target.value = "";
  };

  const handleAddDemoPhoto = () => {
    if (isLimitReached) return;
    playBeep(700, 0.1);
    const canvas = document.createElement("canvas");
    canvas.width = 960;
    canvas.height = 720;
    const ctx = canvas.getContext("2d");

    const count = photos.length;
    const palettes = [
      { bg1: "#FFCA3A", bg2: "#FF5D8F", label: "Pose Bebas" },
      { bg1: "#38BDF8", bg2: "#818CF8", label: "Senyum Santai" },
      { bg1: "#34D399", bg2: "#FFCA3A", label: "Gaya Seru" },
      { bg1: "#F472B6", bg2: "#FB923C", label: "Momen Bareng" },
    ];
    const theme = palettes[count % palettes.length];

    const grad = ctx.createLinearGradient(0, 0, 960, 720);
    grad.addColorStop(0, theme.bg1);
    grad.addColorStop(1, theme.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 960, 720);

    ctx.fillStyle = "#13151F";
    ctx.beginPath();
    ctx.arc(480, 300, 110, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(480, 560, 220, 160, 0, 0, Math.PI);
    ctx.fill();

    ctx.font = "700 34px 'Plus Jakarta Sans', sans-serif";
    ctx.fillStyle = "#F7F8FA";
    ctx.textAlign = "center";
    ctx.fillText(`Jepretan #${count + 1} - ${theme.label}`, 480, 650);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    appendPhoto(dataUrl);

    setFlash(true);
    setTimeout(() => setFlash(false), 140);
  };

  const handleDelete = (item, index) => {
    if (onDeletePhoto) {
      const photoId = typeof item === "object" && item !== null ? item.id : null;
      if (photoId) {
        onDeletePhoto(photoId);
        return;
      }
    }
    setLocalPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFlip = () => {
    setFacingMode((prev) => (prev === "user" ? "environment" : "user"));
  };

  const canFinish = photos.length >= requiredShots;
  const remainingNeeded = Math.max(requiredShots - photos.length, 0);

  const showHttpHint =
    typeof window !== "undefined" &&
    !window.isSecureContext &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1";

  return (
    <div className="booth-screen">
      <BoothTopbar
        currentStep={3}
        onBack={onBack}
        hideBackgroundStep={hideBackgroundStep}
        rightSlot={
          kioskMode ? null : (
            <button
              type="button"
              className="booth-btn-secondary"
              style={styles.topUploadBtn}
              disabled={isLimitReached}
              onClick={() => fileInputRef.current?.click()}
            >
              <IconUpload size={16} />
              <span>Unggah</span>
            </button>
          )
        }
      />

      {!kioskMode && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: "none" }}
          onChange={handleFileUpload}
        />
      )}

      <main className="booth-stage">
        {/* Header & Segmented Timer Control */}
        <div style={styles.headerRow}>
          <div>
            <h1 className="booth-heading" style={styles.title}>
              Ayo jepret!
            </h1>
            <p className="booth-subcopy" style={{ marginTop: 4 }}>
              {countdown !== null
                ? `Tahan pose, jepret dalam ${countdown} detik…`
                : isLimitReached
                ? `Batas maksimal ${normalizedMaxPhotos} foto sudah tercapai. Hapus foto di samping kalau mau jepret lagi.`
                : hasPhotoLimit
                ? `Ambil minimal ${requiredShots} foto (maksimal ${normalizedMaxPhotos} foto).`
                : `Ambil minimal ${requiredShots} foto. Bebas jepret lebih banyak buat cadangan.`}
            </p>
          </div>

          <div style={styles.timerGroup} role="group" aria-label="Pilih timer kamera">
            <span style={styles.timerLabel}>Timer</span>
            <div style={styles.timerSegmented}>
              {[
                { val: 0, label: "Mati" },
                { val: 3, label: "3 dtk" },
                { val: 5, label: "5 dtk" },
                { val: 10, label: "10 dtk" },
              ].map((opt) => {
                const active = timerDuration === opt.val;
                return (
                  <button
                    key={opt.val}
                    type="button"
                    style={{
                      ...styles.timerBtn,
                      ...(active ? styles.timerBtnActive : {}),
                    }}
                    onClick={() => setTimerDuration(opt.val)}
                    disabled={countdown !== null}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="booth-photo-layout">
          {/* Left / Main Column: Viewfinder & Shutter Deck */}
          <div style={styles.cameraCol}>
            <div style={styles.camWrap}>
              {error ? (
                <div style={styles.errorContainer}>
                  <div style={styles.errorIconWrap}>
                    <IconCamera size={28} />
                  </div>
                  <h2 className="booth-heading" style={styles.errorTitle}>
                    Kamera belum aktif
                  </h2>
                  <p style={styles.errorDesc}>{error}</p>

                  {showHttpHint && (
                    <div style={styles.httpHintBox}>
                      <div style={styles.httpHintTitle}>
                        Cara aktifkan kamera di Chrome atau Edge jaringan lokal
                      </div>
                      <ol style={styles.httpHintList}>
                        <li>
                          Buka tab baru lalu ketik:
                          <code style={styles.codeBlock}>
                            chrome://flags/#unsafely-treat-insecure-origin-as-secure
                          </code>
                        </li>
                        <li>
                          Ubah status ke <strong>Enabled</strong> dan masukkan{" "}
                          <strong>{window.location.origin}</strong>
                        </li>
                        <li>
                          Klik <strong>Relaunch</strong> di kanan bawah browser.
                        </li>
                      </ol>
                    </div>
                  )}

                  <div style={styles.errorActions}>
                    <button
                      type="button"
                      className="booth-btn-primary"
                      onClick={() => startCamera(facingMode)}
                    >
                      Coba nyalakan kamera
                    </button>
                    {!kioskMode && (
                      <button
                        type="button"
                        className="booth-btn-secondary"
                        disabled={isLimitReached}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <IconUpload size={16} />
                        <span>Unggah dari perangkat</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="booth-btn-secondary"
                      disabled={isLimitReached}
                      onClick={handleAddDemoPhoto}
                    >
                      <IconImagePlus size={16} />
                      <span>Tambah foto contoh</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    style={{
                      ...styles.video,
                      transform: facingMode === "user" ? "scaleX(-1)" : "none",
                    }}
                    playsInline
                    muted
                  />

                  {flash && <div style={styles.flashOverlay} />}

                  {countdown !== null && (
                    <div style={styles.countdownOverlay}>
                      <div style={styles.countdownNum} className="tabular-nums">
                        {countdown}
                      </div>
                      <span style={styles.countdownTip}>Tahan pose!</span>
                      <button
                        type="button"
                        className="booth-btn-secondary"
                        style={styles.cancelTimerBtn}
                        onClick={handleCancelCountdown}
                      >
                        Batalkan timer
                      </button>
                    </div>
                  )}

                  {/* Minimal live scrim bar */}
                  <div style={styles.hudBar}>
                    {ready && <span style={styles.liveText}>Kamera aktif</span>}
                    <span style={styles.counterText} className="tabular-nums">
                      {hasPhotoLimit
                        ? `${photos.length} / ${normalizedMaxPhotos} foto`
                        : `${photos.length} / ${requiredShots} foto`}
                    </span>
                  </div>
                </>
              )}
            </div>

            <canvas ref={canvasRef} style={{ display: "none" }} />

            {/* Tactile Shutter Controls */}
            {!error && (
              <div style={styles.shutterDeck}>
                {hasMultipleCams ? (
                  <button
                    type="button"
                    className="booth-btn-secondary"
                    style={styles.sideControlBtn}
                    onClick={handleFlip}
                    aria-label="Tukar kamera depan dan belakang"
                    title="Tukar kamera"
                  >
                    <IconFlipCamera size={20} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="booth-btn-secondary"
                    style={styles.sideControlBtn}
                    disabled={isLimitReached}
                    onClick={handleAddDemoPhoto}
                    aria-label="Tambah foto contoh"
                    title={
                      isLimitReached
                        ? `Batas maksimal ${normalizedMaxPhotos} foto tercapai`
                        : "Tambah foto contoh"
                    }
                  >
                    <IconImagePlus size={20} />
                  </button>
                )}

                <button
                  type="button"
                  style={{
                    ...styles.shutterOuter,
                    ...(ready && !isLimitReached ? {} : styles.shutterDisabled),
                    ...(countdown !== null ? styles.shutterCounting : {}),
                  }}
                  onClick={handleShutterClick}
                  disabled={!ready || countdown !== null || isLimitReached}
                  aria-label={
                    isLimitReached
                      ? `Batas maksimal ${normalizedMaxPhotos} foto tercapai`
                      : "Ambil foto"
                  }
                  title={
                    isLimitReached
                      ? `Batas maksimal ${normalizedMaxPhotos} foto tercapai`
                      : "Ambil foto (Spasi / Enter / Remote)"
                  }
                  className="btn-interactive"
                >
                  <span style={styles.shutterInner} className="tabular-nums">
                    {countdown !== null
                      ? countdown
                      : isLimitReached
                      ? "Maks"
                      : timerDuration > 0
                      ? `${timerDuration}d`
                      : ""}
                  </span>
                </button>

                {kioskMode ? (
                  <div style={styles.sideControlSpacer} aria-hidden="true" />
                ) : (
                  <button
                    type="button"
                    className="booth-btn-secondary"
                    style={styles.sideControlBtn}
                    disabled={isLimitReached}
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Unggah foto dari perangkat"
                    title={
                      isLimitReached
                        ? `Batas maksimal ${normalizedMaxPhotos} foto tercapai`
                        : "Unggah foto"
                    }
                  >
                    <IconUpload size={20} />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right / Bottom Column: Shot Reel & Next Action */}
          <aside style={styles.reelPanel}>
            <div style={styles.reelHeader}>
              <h2 style={styles.reelTitle}>Hasil jepretan</h2>
              <span style={styles.reelCount} className="tabular-nums">
                {hasPhotoLimit
                  ? `${photos.length} / ${normalizedMaxPhotos} foto`
                  : `${photos.length} tersimpan`}
              </span>
            </div>

            {photos.length === 0 ? (
              <div style={styles.emptyReel}>
                {kioskMode
                  ? "Belum ada foto. Tekan tombol kuning untuk mulai jepret."
                  : "Belum ada foto. Tekan tombol kuning untuk mulai jepret atau unggah foto dari perangkatmu."}
              </div>
            ) : (
              <div style={styles.thumbGrid}>
                {photos.map((item, i) => {
                  const src = typeof item === "string" ? item : item?.dataUrl;
                  const itemKey =
                    typeof item === "object" && item?.id ? item.id : `photo-${i}`;
                  return (
                    <div key={itemKey} style={styles.thumbItem}>
                      <img
                        src={src}
                        alt={`Jepretan ${i + 1}`}
                        style={styles.thumbImg}
                      />
                      <button
                        type="button"
                        style={styles.thumbDelete}
                        onClick={() => handleDelete(item, i)}
                        aria-label={`Hapus foto ${i + 1}`}
                      >
                        <IconClose size={13} />
                      </button>
                      <span style={styles.thumbNum} className="tabular-nums">
                        {i + 1}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {isLimitReached && (
              <div style={styles.limitNotice}>
                Batas maksimal {normalizedMaxPhotos} foto tercapai. Hapus salah
                satu foto kalau mau jepret lagi.
              </div>
            )}

            <button
              type="button"
              className="booth-btn-primary"
              style={styles.finishBtn}
              disabled={!canFinish}
              onClick={() => onFinish?.(photos)}
            >
              {canFinish
                ? "Pilih foto terbaik"
                : `Ambil ${remainingNeeded} foto lagi`}
            </button>
          </aside>
        </div>
      </main>
    </div>
  );
}

const styles = {
  topUploadBtn: {
    minHeight: 40,
    padding: "6px 12px",
    fontSize: 13,
  },
  headerRow: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 14,
  },
  title: {
    fontSize: "clamp(26px, 4vw, 34px)",
  },
  timerGroup: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  },
  timerLabel: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--booth-muted)",
  },
  timerSegmented: {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: 4,
    borderRadius: 12,
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
  },
  timerBtn: {
    minHeight: 36,
    padding: "6px 12px",
    borderRadius: 8,
    border: "none",
    background: "transparent",
    color: "var(--booth-muted)",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
    transition: "background 0.14s ease, color 0.14s ease",
  },
  timerBtnActive: {
    background: "var(--booth-accent)",
    color: "var(--booth-accent-ink)",
  },
  cameraCol: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
  },
  camWrap: {
    position: "relative",
    width: "100%",
    aspectRatio: "4 / 3",
    maxHeight: "62vh",
    background: "#0C0E16",
    borderRadius: 18,
    border: "1.5px solid var(--booth-border)",
    overflow: "hidden",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  video: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  flashOverlay: {
    position: "absolute",
    inset: 0,
    background: "#FFFFFF",
    animation: "flashEffect 0.18s ease-out forwards",
    pointerEvents: "none",
    zIndex: 12,
  },
  countdownOverlay: {
    position: "absolute",
    inset: 0,
    background: "rgba(19, 21, 31, 0.72)",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    zIndex: 10,
  },
  countdownNum: {
    fontFamily: "var(--font-display)",
    fontSize: "clamp(84px, 14vw, 132px)",
    fontWeight: 800,
    lineHeight: 1,
    color: "var(--booth-accent)",
    animation: "timerPulse 0.45s cubic-bezier(0.16, 1, 0.3, 1)",
  },
  countdownTip: {
    fontFamily: "var(--font-display)",
    fontSize: 20,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
  cancelTimerBtn: {
    marginTop: 8,
    minHeight: 40,
    padding: "8px 16px",
  },
  hudBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: "20px 16px 12px",
    background: "linear-gradient(to top, rgba(19,21,31,0.82), rgba(19,21,31,0))",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    pointerEvents: "none",
  },
  liveText: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--booth-mint)",
  },
  counterText: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--booth-paper)",
    marginLeft: "auto",
  },
  shutterDeck: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
    padding: "4px 0",
  },
  sideControlBtn: {
    width: 50,
    height: 50,
    minHeight: 50,
    padding: 0,
    borderRadius: "50%",
  },
  sideControlSpacer: {
    width: 50,
    height: 50,
    flexShrink: 0,
  },
  shutterOuter: {
    width: 78,
    height: 78,
    borderRadius: "50%",
    border: "4px solid var(--booth-paper)",
    background: "transparent",
    padding: 5,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  shutterInner: {
    width: "100%",
    height: "100%",
    borderRadius: "50%",
    background: "var(--booth-accent)",
    color: "var(--booth-accent-ink)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontFamily: "var(--font-display)",
    fontSize: 20,
    fontWeight: 800,
  },
  shutterDisabled: {
    opacity: 0.4,
    cursor: "not-allowed",
  },
  shutterCounting: {
    borderColor: "var(--booth-coral)",
  },
  errorContainer: {
    width: "100%",
    height: "100%",
    overflowY: "auto",
    padding: "24px 20px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    background: "var(--booth-surface)",
  },
  errorIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 14,
    background: "rgba(255, 202, 58, 0.14)",
    color: "var(--booth-accent)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  errorTitle: {
    fontSize: 20,
    marginBottom: 6,
  },
  errorDesc: {
    margin: "0 0 16px",
    fontSize: 14,
    color: "var(--booth-muted)",
    maxWidth: 420,
    lineHeight: 1.55,
  },
  httpHintBox: {
    background: "var(--booth-canvas)",
    border: "1px solid var(--booth-border-strong)",
    borderRadius: 12,
    padding: "12px 14px",
    marginBottom: 16,
    maxWidth: 440,
    width: "100%",
    textAlign: "left",
  },
  httpHintTitle: {
    fontSize: 13,
    fontWeight: 700,
    color: "var(--booth-accent)",
    marginBottom: 6,
  },
  httpHintList: {
    margin: 0,
    paddingLeft: 18,
    fontSize: 12,
    color: "var(--booth-muted)",
    lineHeight: 1.55,
  },
  codeBlock: {
    display: "block",
    margin: "4px 0",
    padding: "5px 8px",
    borderRadius: 6,
    background: "var(--booth-surface)",
    color: "var(--booth-paper)",
    fontSize: 11,
    wordBreak: "break-all",
  },
  errorActions: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 10,
  },
  reelPanel: {
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-border)",
    borderRadius: 18,
    padding: 18,
    display: "flex",
    flexDirection: "column",
    gap: 14,
  },
  reelHeader: {
    display: "flex",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 8,
  },
  reelTitle: {
    fontFamily: "var(--font-display)",
    fontSize: 18,
    fontWeight: 700,
    margin: 0,
    color: "var(--booth-paper)",
  },
  reelCount: {
    fontSize: 13,
    color: "var(--booth-muted)",
  },
  emptyReel: {
    padding: "24px 14px",
    borderRadius: 12,
    border: "1px dashed var(--booth-border-strong)",
    color: "var(--booth-muted)",
    fontSize: 13,
    lineHeight: 1.5,
    textAlign: "center",
  },
  thumbGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))",
    gap: 10,
    maxHeight: 340,
    overflowY: "auto",
  },
  thumbItem: {
    position: "relative",
    aspectRatio: "4 / 3",
    borderRadius: 10,
    overflow: "hidden",
    background: "#0C0E16",
    border: "1px solid var(--booth-border-strong)",
  },
  thumbImg: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  thumbDelete: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 26,
    height: 26,
    borderRadius: "50%",
    border: "none",
    background: "rgba(19, 21, 31, 0.85)",
    color: "var(--booth-paper)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    padding: 0,
  },
  thumbNum: {
    position: "absolute",
    left: 6,
    bottom: 4,
    fontSize: 11,
    fontWeight: 700,
    color: "#FFFFFF",
    textShadow: "0 1px 4px rgba(0,0,0,0.85)",
  },
  limitNotice: {
    padding: "10px 12px",
    borderRadius: 10,
    background: "rgba(255, 202, 58, 0.12)",
    border: "1px solid rgba(255, 202, 58, 0.35)",
    color: "var(--booth-accent)",
    fontSize: 12.5,
    fontWeight: 600,
    lineHeight: 1.45,
  },
  finishBtn: {
    width: "100%",
  },
};
