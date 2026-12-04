import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import IdleScreen from "./components/IdleScreen.jsx";
import AdminLockButton from "./components/AdminLockButton.jsx";
import OfflineIndicator from "./components/OfflineIndicator.jsx";
import { BoothResetContext } from "./components/BoothTopbar.jsx";
import { createLogger } from "./utils/logger.js";
import {
  BOOTH_MODE_STORAGE_KEY,
  getStoredBoothMode,
  normalizeBoothMode,
} from "./utils/boothMode.js";
import { startVisitorHeartbeat } from "./utils/visitorTracker.js";
import {
  createSessionPhotoId,
  createSessionUploader,
} from "./utils/sessionUploader.js";

const log = createLogger("App");
const IDLE_TIMEOUT_SECONDS = 150;
const IDLE_TIMEOUT_MS = IDLE_TIMEOUT_SECONDS * 1000;

// Lazy-load tiap layar sesi agar bundle awal (IdleScreen) ringan & cepat dibuka
const loadLayoutPicker = () => import("./components/LayoutPicker.jsx");
const loadBackgroundPicker = () => import("./components/BackgroundPicker.jsx");
const loadPhotoSession = () => import("./components/PhotoSession.jsx");
const loadSelectBest = () => import("./components/SelectBest.jsx");
const loadStickerOverlay = () => import("./components/StickerOverlay.jsx");
const loadDigitalCopy = () => import("./components/DigitalCopy.jsx");
const loadDone = () => import("./components/Done.jsx");

const LayoutPicker = React.lazy(loadLayoutPicker);
const BackgroundPicker = React.lazy(loadBackgroundPicker);
const PhotoSession = React.lazy(loadPhotoSession);
const SelectBest = React.lazy(loadSelectBest);
const StickerOverlay = React.lazy(loadStickerOverlay);
const DigitalCopy = React.lazy(loadDigitalCopy);
const Done = React.lazy(loadDone);
const AdminPanel = React.lazy(() => import("./components/AdminPanel.jsx"));

/**
 * App
 * State machine untuk alur photobox lengkap:
 *
 * idle -> layout -> background -> session -> selectBest
 *      -> stickers -> digitalCopy -> done -> (kembali ke idle)
 *
 * Semua data sesi (layout terpilih, background terpilih, foto mentah,
 * foto pilihan, stiker, hasil akhir) disimpan di state App ini dan
 * diteruskan sebagai props ke tiap layar, supaya satu sumber kebenaran
 * (single source of truth).
 *
 * Admin Panel ditumpuk di atas semua layar (overlay gembok pojok kanan
 * atas, selalu terlihat) dan tidak terikat pada state machine screen di atas.
 */
export default function App() {
  const [screen, setScreen] = useState("idle");

  const [selectedLayout, setSelectedLayout] = useState(null);
  const [selectedBackground, setSelectedBackground] = useState(null);
  const [rawPhotos, setRawPhotos] = useState([]); // [{ id, dataUrl }] semua hasil jepretan sesi
  const [chosenPhotos, setChosenPhotos] = useState([]); // subset yang dipilih, sejumlah slot layout
  const [placedStickers, setPlacedStickers] = useState([]);
  const [finalDataUrl, setFinalDataUrl] = useState(null); // hasil akhir untuk print
  const [shareUrl, setShareUrl] = useState(null); // URL share Nextcloud view-only
  const [sessionName, setSessionName] = useState(null); // misal "SESI 230426 193326"

  const sessionUploaderRef = useRef(null);
  if (!sessionUploaderRef.current) {
    sessionUploaderRef.current = createSessionUploader();
  }
  const rawPhotosRef = useRef(rawPhotos);
  rawPhotosRef.current = rawPhotos;
  const rawPhotoUrls = useMemo(
    () => rawPhotos.map((item) => item.dataUrl),
    [rawPhotos]
  );

  const [adminToken, setAdminToken] = useState(null); // null = admin panel tertutup
  const [boothSettings, setBoothSettings] = useState(() => ({
    boothName: "Photobox",
    logoUrl: null,
    mode: getStoredBoothMode(),
    maxPhotos: 15,
  }));

  const loadBoothSettings = async () => {
    try {
      const res = await fetch("/api/settings", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && typeof data === "object") {
        const parsedMax = Number(data.maxPhotos);
        const maxPhotos =
          data.maxPhotos !== undefined &&
          data.maxPhotos !== null &&
          Number.isFinite(parsedMax) &&
          parsedMax >= 0
            ? Math.floor(parsedMax)
            : 15;
        setBoothSettings({
          boothName:
            typeof data.boothName === "string" && data.boothName.trim()
              ? data.boothName.trim()
              : "Photobox",
          logoUrl: typeof data.logoUrl === "string" && data.logoUrl ? data.logoUrl : null,
          mode: getStoredBoothMode(),
          maxPhotos,
        });
      }
    } catch (err) {
      log.warn("Failed to load booth settings", { error: err?.message });
    }
  };

  useEffect(() => {
    loadBoothSettings();
    const stopHeartbeat = startVisitorHeartbeat();
    const handleStorage = (e) => {
      if (e.key === BOOTH_MODE_STORAGE_KEY) {
        const nextMode = normalizeBoothMode(e.newValue);
        setBoothSettings((prev) =>
          prev.mode === nextMode ? prev : { ...prev, mode: nextMode }
        );
      }
    };
    window.addEventListener("storage", handleStorage);
    return () => {
      stopHeartbeat();
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const [timedOutNotice, setTimedOutNotice] = useState(false);

  const navigateTo = (nextScreen, detail) => {
    log.info(`Screen transition: ${screen} -> ${nextScreen}`, detail);
    setScreen(nextScreen);
  };

  const handleAddSessionPhoto = useCallback(
    (dataUrl) => {
      if (typeof dataUrl !== "string" || !dataUrl) return;
      const maxCap =
        Number.isFinite(Number(boothSettings.maxPhotos)) &&
        Number(boothSettings.maxPhotos) > 0
          ? Math.floor(Number(boothSettings.maxPhotos))
          : 0;
      if (maxCap > 0 && rawPhotosRef.current.length >= maxCap) return;

      const id = createSessionPhotoId();
      const nextList = [...rawPhotosRef.current, { id, dataUrl }];
      rawPhotosRef.current = nextList;
      setRawPhotos(nextList);
      sessionUploaderRef.current.enqueueUpload(id, dataUrl);
    },
    [boothSettings.maxPhotos]
  );

  const handleDeleteSessionPhoto = useCallback((photoId) => {
    if (!photoId) return;
    const nextList = rawPhotosRef.current.filter((item) => item.id !== photoId);
    rawPhotosRef.current = nextList;
    setRawPhotos(nextList);
    sessionUploaderRef.current.enqueueDelete(photoId);
  }, []);

  const resetSession = (reason = "user") => {
    log.info("Resetting photobox session", { reason, fromScreen: screen });
    if (reason === "inactivity-timeout") {
      setTimedOutNotice(true);
      setTimeout(() => setTimedOutNotice(false), 3000);
    }
    const shouldKeepOriginals =
      reason === "completed" ||
      screen === "done" ||
      Boolean(sessionUploaderRef.current?.isFinalUploaded?.());
    sessionUploaderRef.current?.dispose({
      deleteOriginals: !shouldKeepOriginals,
    });
    sessionUploaderRef.current = createSessionUploader();
    rawPhotosRef.current = [];
    setSelectedLayout(null);
    setSelectedBackground(null);
    setRawPhotos([]);
    setChosenPhotos([]);
    setPlacedStickers([]);
    setFinalDataUrl(null);
    setShareUrl(null);
    setSessionName(null);
    setScreen("idle");
  };

  const idleSecondsRef = useRef(IDLE_TIMEOUT_SECONDS);
  const idleListenersRef = useRef(new Set());
  const resetSessionRef = useRef(resetSession);
  resetSessionRef.current = resetSession;

  const notifyIdleSeconds = useCallback((nextSeconds) => {
    if (idleSecondsRef.current === nextSeconds) return;
    idleSecondsRef.current = nextSeconds;
    idleListenersRef.current.forEach((listener) => listener(nextSeconds));
  }, []);

  // Inactivity timeout untuk photobox kiosk (kembali ke idle jika ditinggal)
  useEffect(() => {
    if (screen === "idle" || adminToken) {
      notifyIdleSeconds(IDLE_TIMEOUT_SECONDS);
      return;
    }

    let lastActivityAt = Date.now();
    let timedOut = false;
    notifyIdleSeconds(IDLE_TIMEOUT_SECONDS);

    const handleUserActivity = () => {
      if (timedOut) return;
      lastActivityAt = Date.now();
      notifyIdleSeconds(IDLE_TIMEOUT_SECONDS);
    };

    const intervalId = setInterval(() => {
      if (timedOut) return;
      const elapsedMs = Date.now() - lastActivityAt;
      const remaining = Math.max(
        0,
        Math.ceil((IDLE_TIMEOUT_MS - elapsedMs) / 1000)
      );
      notifyIdleSeconds(remaining);
      if (remaining <= 0) {
        timedOut = true;
        clearInterval(intervalId);
        log.warn(`Inactivity timeout (${IDLE_TIMEOUT_SECONDS}s) reached, returning to idle`, {
          screen,
        });
        resetSessionRef.current("inactivity-timeout");
      }
    }, 1000);

    const events = [
      "pointerdown",
      "mousedown",
      "touchstart",
      "keydown",
      "scroll",
      "wheel",
      "booth-activity",
    ];
    events.forEach((ev) =>
      window.addEventListener(ev, handleUserActivity, { passive: true })
    );

    return () => {
      clearInterval(intervalId);
      events.forEach((ev) => window.removeEventListener(ev, handleUserActivity));
    };
  }, [screen, adminToken, notifyIdleSeconds]);

  const boothResetContextValue = useMemo(
    () => ({
      onReset: () => resetSessionRef.current("header-reset"),
      getIdleSeconds: () => idleSecondsRef.current,
      subscribeIdleSeconds: (listener) => {
        idleListenersRef.current.add(listener);
        listener(idleSecondsRef.current);
        return () => {
          idleListenersRef.current.delete(listener);
        };
      },
    }),
    []
  );

  // Prefetch layar berikutnya secara senyap agar perpindahan tahap tetap instan
  useEffect(() => {
    const nextLoaders = {
      idle: [loadLayoutPicker],
      layout: [loadBackgroundPicker, loadPhotoSession],
      background: [loadPhotoSession],
      session: [loadSelectBest],
      selectBest: [loadStickerOverlay],
      stickers: [loadDigitalCopy, loadDone],
      digitalCopy: [loadDone],
    }[screen];
    if (!nextLoaders?.length) return;

    const timer = setTimeout(() => {
      nextLoaders.forEach((load) => {
        load().catch(() => {});
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [screen]);

  const handlePrint = () => {
    log.info("Triggering browser print dialog", { sessionName });
    window.print();
  };

  const isKioskMode = boothSettings.mode === "kiosk";

  const renderScreen = () => {
    switch (screen) {
      case "idle":
        return (
          <IdleScreen
            settings={boothSettings}
            onStart={() => navigateTo("layout")}
          />
        );

      case "layout":
        return (
          <LayoutPicker
            onSelect={(layout) => {
              setSelectedLayout(layout);
              const skipBg = Boolean(
                layout?.frameOverlayUrl && layout?.useBackground === false
              );
              if (skipBg) {
                setSelectedBackground(null);
                navigateTo("session", {
                  layoutId: layout?.id,
                  layoutName: layout?.name,
                  requiredShots: layout?.requiredShots,
                  skippedBackground: true,
                });
              } else {
                navigateTo("background", {
                  layoutId: layout?.id,
                  layoutName: layout?.name,
                  requiredShots: layout?.requiredShots,
                });
              }
            }}
            onBack={() => navigateTo("idle")}
          />
        );

      case "background":
        return (
          <BackgroundPicker
            layout={selectedLayout}
            onSelect={(bg) => {
              setSelectedBackground(bg);
              navigateTo("session", {
                backgroundId: bg?.id,
                backgroundName: bg?.name,
                hasImage: Boolean(bg?.imageUrl),
                fitMode: bg?.fitMode || "cover",
              });
            }}
            onBack={() => navigateTo("layout")}
          />
        );

      case "session": {
        const skipBg = Boolean(
          selectedLayout?.frameOverlayUrl &&
            selectedLayout?.useBackground === false
        );
        return (
          <PhotoSession
            requiredShots={selectedLayout?.requiredShots ?? 1}
            maxPhotos={boothSettings.maxPhotos}
            photos={rawPhotos}
            onAddPhoto={handleAddSessionPhoto}
            onDeletePhoto={handleDeleteSessionPhoto}
            hideBackgroundStep={skipBg}
            kioskMode={isKioskMode}
            shutterDisabled={Boolean(adminToken)}
            onFinish={() => {
              navigateTo("selectBest", {
                capturedCount: rawPhotosRef.current.length,
              });
            }}
            onBack={() => navigateTo(skipBg ? "layout" : "background")}
          />
        );
      }

      case "selectBest":
        return (
          <SelectBest
            allPhotos={rawPhotoUrls}
            requiredShots={selectedLayout?.requiredShots ?? 1}
            maxPhotos={boothSettings.maxPhotos}
            layout={selectedLayout}
            background={selectedBackground}
            boothName={boothSettings.boothName}
            kioskMode={isKioskMode}
            onAddPhotos={(newPhotos) => {
              log.debug("Appended external photos to session", {
                added: newPhotos.length,
              });
              (newPhotos || []).forEach((url) => handleAddSessionPhoto(url));
            }}
            onConfirm={(photos) => {
              setChosenPhotos(photos);
              navigateTo("stickers", { chosenCount: photos.length });
            }}
            onTakeMore={(mode = "retake") => {
              if (mode === "retake") {
                sessionUploaderRef.current?.deleteAllOriginals();
                rawPhotosRef.current = [];
                setRawPhotos([]);
                setChosenPhotos([]);
                navigateTo("session", { reason: "retake-clear" });
              } else {
                navigateTo("session", {
                  reason: "retake-keep",
                  keptCount: rawPhotos.length,
                });
              }
            }}
            onBack={() => navigateTo("session")}
          />
        );

      case "stickers":
        return (
          <StickerOverlay
            layout={selectedLayout}
            background={selectedBackground}
            photos={chosenPhotos}
            boothName={boothSettings.boothName}
            onConfirm={(stickers) => {
              setPlacedStickers(stickers);
              navigateTo("digitalCopy", { stickerCount: stickers.length });
            }}
            onBack={() => navigateTo("selectBest")}
          />
        );

      case "digitalCopy":
        return (
          <DigitalCopy
            layout={selectedLayout}
            background={selectedBackground}
            chosenPhotos={chosenPhotos}
            stickers={placedStickers}
            allOriginalPhotos={rawPhotoUrls}
            rawPhotoItems={rawPhotos}
            sessionUploader={sessionUploaderRef.current}
            boothName={boothSettings.boothName}
            kioskMode={isKioskMode}
            onDone={(dataUrl, nextcloudShareUrl, name) => {
              setFinalDataUrl(dataUrl);
              if (nextcloudShareUrl) setShareUrl(nextcloudShareUrl);
              if (name) setSessionName(name);
              navigateTo("done", {
                sessionName: name,
                hasShareUrl: Boolean(nextcloudShareUrl),
              });
            }}
            onBack={() => navigateTo("stickers")}
          />
        );

      case "done":
        return (
          <Done
            finalDataUrl={finalDataUrl}
            shareUrl={shareUrl}
            sessionName={sessionName}
            kioskMode={isKioskMode}
            onPrint={handlePrint}
            onFinish={() => resetSession("completed")}
          />
        );

      default:
        return null;
    }
  };

  return (
    <>
      <BoothResetContext.Provider value={boothResetContextValue}>
        <React.Suspense
          fallback={
            <div
              className="booth-screen"
              style={{
                alignItems: "center",
                justifyContent: "center",
                color: "var(--booth-muted)",
                fontSize: 14,
                fontWeight: 600,
              }}
            >
              Memuat…
            </div>
          }
        >
          <div key={screen} className="hero-reveal" style={{ display: "flex", flexDirection: "column", flex: 1, width: "100%", minHeight: "100vh" }}>
            {renderScreen()}
          </div>
        </React.Suspense>
      </BoothResetContext.Provider>

      {timedOutNotice && (
        <div
          className="hero-reveal"
          style={{
            position: "fixed",
            bottom: 24,
            left: "50%",
            transform: "translateX(-50%)",
            background: "var(--booth-surface)",
            color: "var(--booth-paper)",
            border: "1px solid var(--booth-border-strong)",
            padding: "12px 22px",
            borderRadius: 14,
            fontSize: 14,
            fontWeight: 600,
            boxShadow: "0 10px 25px rgba(0,0,0,0.45)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--booth-accent)" }} />
          <span>Waktu habis. Kembali ke awal untuk sesi baru.</span>
        </div>
      )}

      {adminToken ? (
        <React.Suspense
          fallback={
            <div
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(19, 21, 31, 0.88)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#F7F8FA",
                fontFamily: "var(--font-body)",
                fontSize: 15,
                fontWeight: 600,
                zIndex: 9999,
              }}
            >
              Memuat Admin Panel…
            </div>
          }
        >
          <AdminPanel
            token={adminToken}
            onSettingsChange={(nextSettings) => {
              if (nextSettings && typeof nextSettings === "object") {
                setBoothSettings(nextSettings);
              }
            }}
            onClose={() => {
              log.info("Admin panel closed");
              setAdminToken(null);
              loadBoothSettings();
            }}
          />
        </React.Suspense>
      ) : (
        <AdminLockButton
          kioskMode={isKioskMode}
          onUnlock={(token) => {
            log.info("Admin panel unlocked");
            setAdminToken(token);
          }}
        />
      )}

      <OfflineIndicator />
    </>
  );
}
