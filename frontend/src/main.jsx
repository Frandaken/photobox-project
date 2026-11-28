import React from "react";
import ReactDOM from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App.jsx";
import "./index.css";
import { createLogger } from "./utils/logger.js";

const log = createLogger("Boot");

log.info("Initializing Photobox frontend", {
  origin: typeof window !== "undefined" ? window.location.origin : "ssr",
  isSecureContext: typeof window !== "undefined" ? window.isSecureContext : null,
  online: typeof navigator !== "undefined" ? navigator.onLine : null,
});

// Registrasi otomatis service worker (aktif baik di mode dev preview maupun produksi kiosk)
registerSW({
  immediate: true,
  onRegisteredSW(swUrl, registration) {
    log.info("Service worker registered", {
      swUrl,
      scope: registration?.scope,
    });
  },
  onOfflineReady() {
    log.info("PWA offline cache ready");
  },
  onNeedRefresh() {
    log.info("New PWA version available, auto-updating");
  },
  onRegisterError(err) {
    log.warn("Service worker registration error", {
      error: err?.message || String(err),
    });
  },
});

const rootElement = document.getElementById("root");
if (rootElement) {
  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
  log.debug("Mounted React root");
}
