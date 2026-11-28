import React from "react";
import { useOnlineStatus } from "../hooks/useOnlineStatus.js";

/**
 * OfflineIndicator
 * Menampilkan pemberitahuan ringkas ketika perangkat kiosk kehilangan koneksi jaringan.
 */
export default function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div style={styles.banner} role="status" aria-live="polite">
      <span style={styles.dot} aria-hidden="true" />
      <span>Mode offline — menggunakan aset tersimpan</span>
    </div>
  );
}

const styles = {
  banner: {
    position: "fixed",
    left: 16,
    bottom: 16,
    zIndex: 9990,
    display: "inline-flex",
    alignItems: "center",
    gap: 8,
    padding: "9px 14px",
    borderRadius: 10,
    background: "var(--booth-surface)",
    border: "1px solid var(--booth-accent)",
    color: "var(--booth-paper)",
    fontFamily: "var(--font-body)",
    fontSize: 13,
    fontWeight: 600,
    boxShadow: "0 12px 28px rgba(0, 0, 0, 0.45)",
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: "var(--booth-accent)",
    flexShrink: 0,
  },
};
