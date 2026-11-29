export const BOOTH_MODE_STORAGE_KEY = "photobox_booth_mode";

export function normalizeBoothMode(value) {
  return value === "kiosk" ? "kiosk" : "normal";
}

/**
 * Reads the last saved booth mode ("normal" | "kiosk") from localStorage.
 * Defaults to "normal" when no value is stored or localStorage is unavailable.
 */
export function getStoredBoothMode() {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return "normal";
    }
    return normalizeBoothMode(window.localStorage.getItem(BOOTH_MODE_STORAGE_KEY));
  } catch {
    return "normal";
  }
}

/**
 * Persists the booth mode ("normal" | "kiosk") to localStorage for this device.
 */
export function setStoredBoothMode(mode) {
  const normalized = normalizeBoothMode(mode);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(BOOTH_MODE_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
  return normalized;
}
