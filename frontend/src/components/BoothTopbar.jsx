import React from "react";
import { IconArrowLeft } from "./BoothIcons.jsx";

const STEPS = [
  { num: 1, label: "Frame" },
  { num: 2, label: "Latar" },
  { num: 3, label: "Foto" },
  { num: 4, label: "Pilih" },
  { num: 5, label: "Stiker" },
  { num: 6, label: "Hasil" },
];

/**
 * Shared top navigation bar for the 6-step photobox guest sequence.
 * Numbering is used deliberately because the booth flow is a strict linear process.
 */
export default function BoothTopbar({ currentStep, onBack, rightSlot = null }) {
  return (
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
        {STEPS.map((step) => {
          const isActive = step.num === currentStep;
          const isDone = step.num < currentStep;
          return (
            <div
              key={step.num}
              className={`booth-step-item${isActive ? " is-active" : ""}${isDone ? " is-done" : ""}`}
              aria-current={isActive ? "step" : undefined}
            >
              <span className="booth-step-num">{step.num}</span>
              <span className="booth-step-label">{step.label}</span>
            </div>
          );
        })}
      </nav>

      <div className="booth-topbar-right">{rightSlot}</div>
    </header>
  );
}
