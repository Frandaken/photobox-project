import React, { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  IconAlert,
  IconArrowLeft,
  IconClose,
  IconRotateCcw,
} from "./BoothIcons.jsx";

export const BoothResetContext = createContext(null);

const STEPS = [
  { num: 1, label: "Frame" },
  { num: 2, label: "Latar" },
  { num: 3, label: "Foto" },
  { num: 4, label: "Pilih" },
  { num: 5, label: "Stiker" },
  { num: 6, label: "Hasil" },
];

function IdleTimeoutPill() {
  const ctx = useContext(BoothResetContext);
  const subscribe =
    ctx && typeof ctx === "object" ? ctx.subscribeIdleSeconds : null;
  const getInitial =
    ctx && typeof ctx === "object" ? ctx.getIdleSeconds : null;

  const [seconds, setSeconds] = useState(() =>
    typeof getInitial === "function" ? getInitial() : null
  );

  useEffect(() => {
    if (typeof subscribe !== "function") return;
    return subscribe(setSeconds);
  }, [subscribe]);

  if (typeof seconds !== "number") return null;

  return (
    <span
      className={`booth-home-timer tabular-nums${seconds <= 30 ? " is-warning" : ""}`}
      title={`Otomatis kembali ke awal dalam ${seconds} detik jika tidak ada aktivitas`}
      aria-label={`Sisa waktu sesi ${seconds} detik`}
    >
      {seconds}s
    </span>
  );
}

/**
 * Shared top navigation bar for the 6-step photobox guest sequence.
 * Numbering is used deliberately because the booth flow is a strict linear process.
 */
export default function BoothTopbar({
  currentStep,
  onBack,
  onResetHome,
  rightSlot = null,
  hideBackgroundStep = false,
}) {
  const contextValue = useContext(BoothResetContext);
  const contextReset =
    typeof contextValue === "function"
      ? contextValue
      : contextValue?.onReset || null;
  const handleResetHome = onResetHome || contextReset;
  const [confirmOpen, setConfirmOpen] = useState(false);

  const visibleSteps = hideBackgroundStep
    ? STEPS.filter((s) => s.num !== 2)
    : STEPS;

  useEffect(() => {
    if (!confirmOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setConfirmOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmOpen]);

  const confirmDialog =
    confirmOpen && handleResetHome ? (
      <div
        className="booth-confirm-backdrop no-print"
        role="dialog"
        aria-modal="true"
        aria-labelledby="booth-reset-modal-title"
        aria-describedby="booth-reset-modal-desc"
        onClick={(e) => {
          if (e.target === e.currentTarget) setConfirmOpen(false);
        }}
      >
        <div className="booth-confirm-card hero-reveal">
          <div className="booth-confirm-header">
            <div className="booth-confirm-icon">
              <IconAlert size={22} />
            </div>
            <button
              type="button"
              className="booth-confirm-close"
              onClick={() => setConfirmOpen(false)}
              aria-label="Tutup dialog"
            >
              <IconClose size={16} />
            </button>
          </div>

          <h2 id="booth-reset-modal-title" className="booth-confirm-title">
            Kembali ke awal?
          </h2>
          <p id="booth-reset-modal-desc" className="booth-confirm-desc">
            Semua progres, fotomu, dan stiker di sesi ini akan hilang. Yakin mau
            mulai dari awal?
          </p>

          <div className="booth-confirm-actions">
            <button
              type="button"
              className="booth-confirm-cancel"
              onClick={() => setConfirmOpen(false)}
            >
              Batal
            </button>
            <button
              type="button"
              className="booth-confirm-danger"
              onClick={() => {
                setConfirmOpen(false);
                handleResetHome();
              }}
            >
              Ya, kembali ke awal
            </button>
          </div>
        </div>
      </div>
    ) : null;

  return (
    <>
      <header className="booth-topbar">
        {onBack ? (
          <button type="button" className="booth-back-btn" onClick={onBack}>
            <IconArrowLeft size={18} />
            <span>Kembali</span>
          </button>
        ) : (
          <span style={{ minWidth: 88 }} />
        )}

        <nav className="booth-stepper" aria-label="Tahap sesi foto">
          {visibleSteps.map((step, idx) => {
            const isActive = step.num === currentStep;
            const isDone = step.num < currentStep;
            return (
              <div
                key={step.num}
                className={`booth-step-item${isActive ? " is-active" : ""}${isDone ? " is-done" : ""}`}
                aria-current={isActive ? "step" : undefined}
              >
                <span className="booth-step-num">{idx + 1}</span>
                <span className="booth-step-label">{step.label}</span>
              </div>
            );
          })}
        </nav>

        <div className="booth-topbar-right">
          {rightSlot}
          {handleResetHome && (
            <button
              type="button"
              className="booth-home-btn"
              onClick={() => setConfirmOpen(true)}
            >
              <IconRotateCcw size={15} />
              <span>Kembali ke awal</span>
              <IdleTimeoutPill />
            </button>
          )}
        </div>
      </header>

      {confirmDialog &&
        (typeof document !== "undefined"
          ? createPortal(confirmDialog, document.body)
          : confirmDialog)}
    </>
  );
}
