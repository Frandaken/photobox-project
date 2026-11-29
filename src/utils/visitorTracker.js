const VISITOR_ID_STORAGE_KEY = "photobox_visitor_id";
const VISITOR_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
const HEARTBEAT_INTERVAL_MS = 25000;

function generateVisitorId() {
  try {
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      return `v_${hex}`;
    }
  } catch {
    // Fallback below
  }
  return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateVisitorId() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
      if (existing && VISITOR_ID_REGEX.test(existing)) {
        return existing;
      }
      const created = generateVisitorId();
      window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
      return created;
    }
  } catch {
    // Ignore storage restriction (e.g., private browsing)
  }
  return generateVisitorId();
}

/**
 * Starts lightweight visitor heartbeat tracking for the current browser session.
 * Returns a cleanup function.
 */
export function startVisitorHeartbeat() {
  const visitorId = getOrCreateVisitorId();
  let stopped = false;

  const sendHeartbeat = () => {
    if (stopped || (typeof document !== "undefined" && document.hidden)) return;
    fetch("/api/visitors/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorId }),
      cache: "no-store",
    }).catch(() => {});
  };

  const sendLeave = () => {
    const payload = JSON.stringify({ visitorId });
    try {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon("/api/visitors/leave", blob);
        return;
      }
    } catch {
      // Fallback below
    }
    fetch("/api/visitors/leave", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  };

  const handleVisibility = () => {
    if (!document.hidden) {
      sendHeartbeat();
    }
  };

  sendHeartbeat();
  const intervalId = setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);

  document.addEventListener("visibilitychange", handleVisibility);
  window.addEventListener("pagehide", sendLeave);

  return () => {
    stopped = true;
    clearInterval(intervalId);
    document.removeEventListener("visibilitychange", handleVisibility);
    window.removeEventListener("pagehide", sendLeave);
  };
}
