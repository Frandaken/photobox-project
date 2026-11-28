import React, { useState, useEffect, useRef, useCallback } from "react";
import { IconClose } from "./BoothIcons.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("AdminAuth");
const MAX_PIN_LENGTH = 10;

function IconLock({ size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

function IconBackspace({ size = 20 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 5H9l-6 7 6 7h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z" />
      <line x1="17" y1="9.5" x2="12" y2="14.5" />
      <line x1="12" y1="9.5" x2="17" y2="14.5" />
    </svg>
  );
}

export default function AdminLockButton({ onUnlock, kioskMode = false }) {
  const [isOpen, setIsOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const hiddenInputRef = useRef(null);
  const pinRef = useRef(pin);
  const loadingRef = useRef(loading);

  pinRef.current = pin;
  loadingRef.current = loading;

  const openModal = useCallback(() => {
    setIsOpen(true);
    setError("");
    setPin("");
  }, []);

  const closeModal = useCallback(() => {
    setIsOpen(false);
    setError("");
    setPin("");
  }, []);

  const submitPin = useCallback(
    async (e) => {
      if (e && e.preventDefault) e.preventDefault();
      const currentPin = pinRef.current;
      if (!currentPin || loadingRef.current) return;

      setError("");
      setLoading(true);

      try {
        log.debug("Submitting admin PIN authentication");
        const res = await fetch("/api/admin/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: currentPin }),
        });
        const text = await res.text();
        const data = text.trim() ? JSON.parse(text) : {};

        if (!res.ok) {
          log.warn("Admin login rejected", { status: res.status });
          setError(data.error || "PIN tidak cocok");
          setShakeKey((k) => k + 1);
          setPin("");
        } else if (!data.token) {
          log.warn("Admin login returned empty token", { status: res.status });
          setError("Respons server tidak valid");
          setShakeKey((k) => k + 1);
        } else {
          log.info("Admin login accepted");
          setIsOpen(false);
          setPin("");
          setError("");
          onUnlock(data.token);
        }
      } catch (err) {
        log.error("Admin login network error", { error: err?.message });
        setError("Gagal menghubungi server");
        setShakeKey((k) => k + 1);
      } finally {
        setLoading(false);
      }
    },
    [onUnlock]
  );

  // Dukungan buka via URL hash (#admin) atau shortcut Ctrl+Shift+A / Alt+A + ketik langsung di keyboard
  useEffect(() => {
    const checkHash = () => {
      if (
        window.location.hash === "#admin" ||
        window.location.search.includes("admin=true")
      ) {
        openModal();
      }
    };
    checkHash();
    window.addEventListener("hashchange", checkHash);

    const handleKeyDown = (e) => {
      if (
        (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "a") ||
        (e.altKey && e.key.toLowerCase() === "a")
      ) {
        e.preventDefault();
        setIsOpen((prev) => {
          if (prev) {
            setError("");
            setPin("");
            return false;
          }
          setError("");
          setPin("");
          return true;
        });
        return;
      }

      if (!isOpen) return;

      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
        return;
      }

      // Jika fokus bukan di input tersembunyi, tetap tangkap ketikan angka/Backspace/Enter
      if (document.activeElement !== hiddenInputRef.current) {
        if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          setError("");
          setPin((prev) =>
            prev.length < MAX_PIN_LENGTH ? prev + e.key : prev
          );
        } else if (e.key === "Backspace") {
          e.preventDefault();
          setError("");
          setPin((prev) => prev.slice(0, -1));
        } else if (e.key === "Enter") {
          e.preventDefault();
          submitPin();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("hashchange", checkHash);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, openModal, closeModal, submitPin]);

  useEffect(() => {
    if (isOpen && hiddenInputRef.current) {
      hiddenInputRef.current.focus();
    }
  }, [isOpen]);

  const handleKeypadPress = (val) => {
    if (loading) return;
    setError("");
    if (val === "CLEAR") {
      setPin("");
    } else if (val === "BACKSPACE") {
      setPin((prev) => prev.slice(0, -1));
    } else if (pin.length < MAX_PIN_LENGTH) {
      setPin((prev) => prev + val);
    }
  };

  // Jumlah indikator titik: minimal 6 slot agar rapi, meluas otomatis jika PIN > 6 digit
  const dotSlots = Math.max(6, Math.min(pin.length, MAX_PIN_LENGTH));

  const isAccentActive = kioskMode || isHovered;

  return (
    <>
      {/* Tombol Gembok Diskrit di Pojok Kanan Bawah */}
      <button
        type="button"
        className="no-print"
        onClick={openModal}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        title={kioskMode ? "Admin Panel — Mode Kiosk (Alt+A)" : "Admin Panel (Alt+A)"}
        aria-label="Buka Admin Panel"
        style={{
          ...styles.lockTrigger,
          borderColor: isAccentActive
            ? "var(--booth-accent)"
            : "var(--booth-border-strong)",
          color: isAccentActive ? "var(--booth-accent)" : "var(--booth-muted)",
          background: isAccentActive
            ? "var(--booth-surface-hover)"
            : "rgba(28, 32, 48, 0.9)",
        }}
      >
        <IconLock size={19} />
      </button>

      {/* Modal PIN Admin — Playful Dark Booth */}
      {isOpen && (
        <div
          className="no-print"
          style={styles.backdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-pin-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div style={styles.card} className="hero-reveal">
            {/* Header */}
            <div style={styles.header}>
              <div style={styles.headerLeft}>
                <div style={styles.iconBadge}>
                  <IconLock size={18} />
                </div>
                <div>
                  <h2 id="admin-pin-title" style={styles.title}>
                    Akses Admin
                  </h2>
                  <p style={styles.subtitle}>
                    Masukkan PIN untuk kelola booth
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Tutup dialog PIN"
                style={styles.closeBtn}
              >
                <IconClose size={18} />
              </button>
            </div>

            {/* PIN Display Well (mendukung ketik keyboard + tap keypad) */}
            <form onSubmit={submitPin}>
              <div
                key={shakeKey}
                className={shakeKey > 0 && error ? "pin-shake" : undefined}
                onClick={() => hiddenInputRef.current?.focus()}
                style={{
                  ...styles.pinWell,
                  borderColor: error
                    ? "var(--booth-coral)"
                    : pin.length > 0
                    ? "var(--booth-accent)"
                    : "var(--booth-border)",
                }}
              >
                <input
                  ref={hiddenInputRef}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label="PIN Admin"
                  value={pin}
                  maxLength={MAX_PIN_LENGTH}
                  onChange={(e) => {
                    setError("");
                    setPin(e.target.value.slice(0, MAX_PIN_LENGTH));
                  }}
                  style={styles.hiddenInput}
                />

                <div style={styles.dotsRow} aria-hidden="true">
                  {Array.from({ length: dotSlots }).map((_, idx) => {
                    const filled = idx < pin.length;
                    return (
                      <span
                        key={idx}
                        style={{
                          ...styles.pinDot,
                          ...(filled ? styles.pinDotFilled : {}),
                        }}
                      />
                    );
                  })}
                </div>

                <span style={styles.pinHint} className="tabular-nums">
                  {pin.length > 0
                    ? `${pin.length} karakter dimasukkan`
                    : "Ketuk angka atau ketik PIN"}
                </span>
              </div>

              {/* Error feedback */}
              <div style={styles.errorSlot} role="alert" aria-live="polite">
                {error && <span style={styles.errorText}>{error}</span>}
              </div>

              {/* On-Screen Numeric Keypad (Kiosk Touch Friendly) */}
              <div style={styles.keypadGrid}>
                {[
                  "1",
                  "2",
                  "3",
                  "4",
                  "5",
                  "6",
                  "7",
                  "8",
                  "9",
                  "CLEAR",
                  "0",
                  "BACKSPACE",
                ].map((key) => {
                  const isClear = key === "CLEAR";
                  const isBackspace = key === "BACKSPACE";
                  const isUtility = isClear || isBackspace;
                  const isDisabled =
                    loading || (isUtility && pin.length === 0);

                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isDisabled}
                      className="admin-pin-key"
                      onClick={() => handleKeypadPress(key)}
                      aria-label={
                        isClear
                          ? "Hapus semua"
                          : isBackspace
                          ? "Hapus satu karakter"
                          : `Angka ${key}`
                      }
                      style={{
                        ...styles.keyBtn,
                        ...(isClear ? styles.keyClear : {}),
                        ...(isBackspace ? styles.keyBackspace : {}),
                        ...(isDisabled ? styles.keyDisabled : {}),
                      }}
                    >
                      {isClear ? (
                        "Ulang"
                      ) : isBackspace ? (
                        <IconBackspace size={20} />
                      ) : (
                        <span className="tabular-nums">{key}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Action Buttons */}
              <div style={styles.actions}>
                <button
                  type="button"
                  className="booth-btn-secondary"
                  style={styles.actionBtn}
                  onClick={closeModal}
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="booth-btn-primary"
                  style={styles.actionBtn}
                  disabled={loading || !pin}
                >
                  {loading ? "Memeriksa…" : "Buka panel"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

const styles = {
  lockTrigger: {
    position: "fixed",
    bottom: 16,
    right: 16,
    zIndex: 9999,
    width: 44,
    height: 44,
    borderRadius: "50%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderStyle: "solid",
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
    cursor: "pointer",
    transition: "all 0.16s ease",
    padding: 0,
  },
  backdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 100000,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(10, 12, 18, 0.8)",
    backdropFilter: "blur(8px)",
    padding: 16,
  },
  card: {
    width: "100%",
    maxWidth: 360,
    background: "var(--booth-surface)",
    border: "1.5px solid var(--booth-border-strong)",
    borderRadius: 22,
    padding: 22,
    boxShadow: "0 28px 64px rgba(0, 0, 0, 0.65)",
    color: "var(--booth-paper)",
    fontFamily: "var(--font-body)",
  },
  header: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 18,
  },
  headerLeft: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    background: "var(--booth-canvas)",
    border: "1px solid var(--booth-border-strong)",
    color: "var(--booth-accent)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  title: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: 20,
    fontWeight: 700,
    letterSpacing: "-0.02em",
    lineHeight: 1.15,
    color: "var(--booth-paper)",
  },
  subtitle: {
    margin: "3px 0 0",
    fontSize: 13,
    color: "var(--booth-muted)",
    lineHeight: 1.35,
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
    flexShrink: 0,
  },
  pinWell: {
    position: "relative",
    background: "var(--booth-canvas)",
    borderWidth: 1.5,
    borderStyle: "solid",
    borderRadius: 14,
    padding: "16px 14px 12px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 10,
    cursor: "text",
    transition: "border-color 0.16s ease",
  },
  hiddenInput: {
    position: "absolute",
    opacity: 0,
    width: 1,
    height: 1,
    pointerEvents: "none",
  },
  dotsRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    minHeight: 18,
    flexWrap: "wrap",
  },
  pinDot: {
    width: 12,
    height: 12,
    borderRadius: "50%",
    background: "var(--booth-surface-hover)",
    borderWidth: 1.5,
    borderStyle: "solid",
    borderColor: "var(--booth-border-strong)",
    transition: "transform 0.14s ease, background 0.14s ease, border-color 0.14s ease",
  },
  pinDotFilled: {
    background: "var(--booth-accent)",
    borderColor: "var(--booth-accent)",
    transform: "scale(1.15)",
  },
  pinHint: {
    fontSize: 12,
    color: "var(--booth-muted)",
    fontWeight: 500,
  },
  errorSlot: {
    minHeight: 24,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    margin: "8px 0 10px",
  },
  errorText: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--booth-coral)",
    textAlign: "center",
  },
  keypadGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
    gap: 10,
    marginBottom: 16,
  },
  keyBtn: {
    height: 54,
    borderRadius: 13,
    background: "var(--booth-surface-hover)",
    borderWidth: 1,
    borderStyle: "solid",
    borderColor: "var(--booth-border)",
    color: "var(--booth-paper)",
    fontFamily: "var(--font-display)",
    fontSize: 22,
    fontWeight: 700,
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    userSelect: "none",
  },
  keyClear: {
    fontFamily: "var(--font-body)",
    fontSize: 13,
    fontWeight: 600,
    color: "#FF85AB",
    background: "rgba(255, 93, 143, 0.1)",
    borderColor: "rgba(255, 93, 143, 0.28)",
  },
  keyBackspace: {
    color: "var(--booth-accent)",
    background: "rgba(255, 202, 58, 0.08)",
    borderColor: "rgba(255, 202, 58, 0.25)",
  },
  keyDisabled: {
    opacity: 0.4,
    cursor: "not-allowed",
  },
  actions: {
    display: "grid",
    gridTemplateColumns: "1fr 1.35fr",
    gap: 10,
  },
  actionBtn: {
    width: "100%",
    minHeight: 46,
    padding: "10px 14px",
  },
};
