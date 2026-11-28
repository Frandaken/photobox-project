import { useEffect, useState } from "react";
import { createLogger } from "../utils/logger.js";

const log = createLogger("PWA");

/**
 * usePWAInstall
 * Menangani event beforeinstallprompt (Chromium/Desktop/Android/Kiosk),
 * deteksi mode standalone (sudah terpasang), serta fallback iOS Safari.
 */
export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    const iosDetected = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(iosDetected);

    log.debug("PWA environment checked", { isStandalone, isIOS: iosDetected });

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      log.info("Captured beforeinstallprompt event (kiosk install available)");
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      log.info("PWA installed successfully (appinstalled event)");
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    log.info("Showing native PWA install prompt");
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    log.info("PWA install prompt result", { outcome });
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}
