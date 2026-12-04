import React, { useEffect, useState, useCallback, useMemo } from "react";
import BoothTopbar from "./BoothTopbar.jsx";
import { IconArrowLeft } from "./BoothIcons.jsx";
import { createLogger } from "../utils/logger.js";

const log = createLogger("LayoutPicker");
const UNGROUPED_ID = "__ungrouped__";

function MiniLayoutPaper({ layout, compact = false }) {
  const [overlayBroken, setOverlayBroken] = useState(false);

  return (
    <div
      style={{
        ...styles.paperFrame,
        aspectRatio: `${layout.canvasWidth} / ${layout.canvasHeight}`,
        borderRadius: compact ? 3 : 4,
      }}
    >
      {(layout.slots || []).map((slot, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            left: `${(slot.x / layout.canvasWidth) * 100}%`,
            top: `${(slot.y / layout.canvasHeight) * 100}%`,
            width: `${(slot.width / layout.canvasWidth) * 100}%`,
            height: `${(slot.height / layout.canvasHeight) * 100}%`,
            background: "#262B40",
            borderRadius: compact ? 1 : 2,
          }}
        />
      ))}
      {layout.frameOverlayUrl && !overlayBroken && (
        <img
          src={layout.frameOverlayUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setOverlayBroken(true)}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            pointerEvents: "none",
          }}
        />
      )}
      {!compact &&
        (layout.elements || []).map((el, idx) => (
          <div
            key={el.id || idx}
            style={{
              position: "absolute",
              left: `${(el.x / layout.canvasWidth) * 100}%`,
              top: `${(el.y / layout.canvasHeight) * 100}%`,
              width: `${(el.width / layout.canvasWidth) * 100}%`,
              height: `${(el.height / layout.canvasHeight) * 100}%`,
              background:
                el.type === "qrcode"
                  ? el.transparentBg
                    ? "rgba(255,255,255,0.6)"
                    : el.bgColor || "#FFFFFF"
                  : el.bgColor || "transparent",
              border:
                el.type === "qrcode"
                  ? "1px solid rgba(19,21,31,0.45)"
                  : "1px dashed rgba(19,21,31,0.35)",
              borderRadius: 2,
              pointerEvents: "none",
            }}
          />
        ))}
    </div>
  );
}

export default function LayoutPicker({ onSelect, onBack }) {
  const [layouts, setLayouts] = useState([]);
  const [frameGroups, setFrameGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [brokenThumbIds, setBrokenThumbIds] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadCatalog = useCallback(() => {
    const startMs = Date.now();
    setLoading(true);
    setLoadError(false);
    log.debug("Fetching /api/layouts and /api/frame-groups");

    const fetchJson = async (url) => {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.trim()) throw new Error("Respons kosong");
      return JSON.parse(text);
    };

    Promise.all([
      fetchJson("/api/layouts"),
      fetchJson("/api/frame-groups").catch(() => []),
    ])
      .then(([layoutsData, groupsData]) => {
        const list = Array.isArray(layoutsData) ? layoutsData : [];
        const groups = Array.isArray(groupsData) ? groupsData : [];
        log.info("Loaded layouts & frame groups", {
          layouts: list.length,
          groups: groups.length,
          durationMs: Date.now() - startMs,
        });
        setLayouts(list);
        setFrameGroups(groups);
        setBrokenThumbIds({});
      })
      .catch((err) => {
        log.warn("Failed to load layouts", {
          error: err?.message,
          durationMs: Date.now() - startMs,
        });
        setLayouts([]);
        setFrameGroups([]);
        setLoadError(true);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const groupCards = useMemo(() => {
    if (!layouts.length || !frameGroups.length) return [];

    const validGroupIds = new Set(frameGroups.map((g) => g.id));
    const cards = [];

    for (const group of frameGroups) {
      const matched = layouts.filter((l) => l.groupId === group.id);
      if (matched.length > 0) {
        cards.push({
          id: group.id,
          name: group.name,
          description: group.description || "",
          thumbnailUrl: group.thumbnailUrl || null,
          layouts: matched,
        });
      }
    }

    if (cards.length > 0) {
      const ungrouped = layouts.filter(
        (l) => !l.groupId || !validGroupIds.has(l.groupId)
      );
      if (ungrouped.length > 0) {
        cards.push({
          id: UNGROUPED_ID,
          name: "Lainnya",
          description: "Pilihan desain frame lainnya",
          thumbnailUrl: null,
          layouts: ungrouped,
        });
      }
    }

    return cards;
  }, [layouts, frameGroups]);

  const hasGroups = groupCards.length > 0;
  const activeGroup = useMemo(() => {
    if (!hasGroups || !selectedGroupId) return null;
    return groupCards.find((g) => g.id === selectedGroupId) || null;
  }, [hasGroups, groupCards, selectedGroupId]);

  const showingGroupGrid = hasGroups && !activeGroup;
  const visibleLayouts = activeGroup ? activeGroup.layouts : layouts;

  const handleTopbarBack = () => {
    if (activeGroup) {
      setSelectedGroupId(null);
      return;
    }
    onBack?.();
  };

  const markThumbBroken = (groupId) => {
    setBrokenThumbIds((prev) => ({ ...prev, [groupId]: true }));
  };

  return (
    <div className="booth-screen">
      <BoothTopbar currentStep={1} onBack={handleTopbarBack} />

      <main className="booth-stage">
        <div className="booth-stage-head-row">
          <div>
            <h1 className="booth-heading" style={styles.title}>
              {showingGroupGrid
                ? "Pilih kategori frame"
                : activeGroup
                ? activeGroup.name
                : "Mau gaya strip yang mana?"}
            </h1>
            <p className="booth-subcopy">
              {showingGroupGrid
                ? "Pilih grup jumlah foto terlebih dahulu, lalu tentukan desain framenya."
                : activeGroup?.description ||
                  "Pilih susunan dan desain frame yang ingin kamu cetak."}
            </p>
          </div>

          {activeGroup && (
            <button
              type="button"
              className="booth-btn-secondary"
              onClick={() => setSelectedGroupId(null)}
            >
              <IconArrowLeft size={16} />
              <span>Ganti grup</span>
            </button>
          )}
        </div>

        {loading && (
          <div style={styles.stateBox}>Menyiapkan pilihan frame…</div>
        )}

        {!loading && (loadError || layouts.length === 0) && (
          <div style={styles.stateBox}>
            <p style={{ margin: "0 0 14px", color: "var(--booth-paper)" }}>
              Pilihan frame belum bisa dimuat dari server.
            </p>
            <button
              type="button"
              className="booth-btn-secondary"
              onClick={loadCatalog}
            >
              Coba muat ulang
            </button>
          </div>
        )}

        {!loading && layouts.length > 0 && showingGroupGrid && (
          <div className="booth-group-grid">
            {groupCards.map((group) => {
              const showCustomThumb =
                Boolean(group.thumbnailUrl) && !brokenThumbIds[group.id];
              const previewLayouts = group.layouts.slice(0, 3);

              return (
                <button
                  key={group.id}
                  type="button"
                  className="booth-group-card"
                  onClick={() => setSelectedGroupId(group.id)}
                >
                  <div className="booth-group-thumb-stage">
                    {showCustomThumb ? (
                      <img
                        src={group.thumbnailUrl}
                        alt={group.name}
                        referrerPolicy="no-referrer"
                        className="booth-group-thumb-img"
                        onError={() => markThumbBroken(group.id)}
                      />
                    ) : (
                      <div className="booth-group-collage">
                        {previewLayouts.map((layout, idx) => (
                          <div
                            key={layout.id}
                            className={`booth-group-collage-item is-count-${previewLayouts.length} is-idx-${idx}`}
                          >
                            <MiniLayoutPaper layout={layout} compact />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="booth-group-card-body">
                    <span className="booth-group-card-title">{group.name}</span>
                    {group.description && (
                      <span className="booth-group-card-desc">
                        {group.description}
                      </span>
                    )}
                    <span className="booth-group-card-meta tabular-nums">
                      {group.layouts.length} desain frame
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!loading && layouts.length > 0 && !showingGroupGrid && (
          <div className="booth-picker-grid">
            {visibleLayouts.map((layout) => (
              <button
                key={layout.id}
                type="button"
                className="booth-choice-tile"
                onClick={() => onSelect(layout)}
              >
                <div style={styles.previewStage}>
                  <MiniLayoutPaper layout={layout} />
                </div>

                <div style={styles.metaBlock}>
                  <span style={styles.cardName}>{layout.name}</span>
                  <span style={styles.cardMeta} className="tabular-nums">
                    {layout.requiredShots} foto · ukuran {layout.paperHint}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

const styles = {
  title: {
    fontSize: "clamp(26px, 4vw, 36px)",
  },
  stateBox: {
    marginTop: 28,
    padding: "32px 24px",
    borderRadius: 16,
    border: "1px solid var(--booth-border)",
    background: "var(--booth-surface)",
    color: "var(--booth-muted)",
    textAlign: "center",
    fontSize: 15,
  },
  previewStage: {
    width: "100%",
    height: 168,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "rgba(19, 21, 31, 0.55)",
    borderRadius: 10,
    padding: 14,
  },
  paperFrame: {
    position: "relative",
    height: "100%",
    maxWidth: "100%",
    background: "var(--booth-paper)",
    borderRadius: 4,
    overflow: "hidden",
    boxShadow: "0 8px 20px rgba(0, 0, 0, 0.35)",
  },
  metaBlock: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    width: "100%",
  },
  cardName: {
    fontFamily: "var(--font-display)",
    fontSize: 17,
    fontWeight: 700,
    color: "var(--booth-paper)",
  },
  cardMeta: {
    fontSize: 13,
    color: "var(--booth-muted)",
  },
};
