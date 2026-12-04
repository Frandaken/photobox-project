import fs from "fs/promises";
import path from "path";
import { logVerbose, logWarn } from "./logger.js";

/**
 * frameStats.js
 * Pelacakan statistik penggunaan frame/layout (Hari Ini, Bulan Ini, Total)
 * berbasis Asia/Jakarta (WIB) dengan penyimpanan persisten atomik di DATA_DIR.
 */

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const STATS_FILE = path.join(DATA_DIR, "frame-stats.json");

const FRAME_ID_REGEX = /^[a-zA-Z0-9_-]{1,80}$/;
const DAY_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY_REGEX = /^\d{4}-\d{2}$/;
const MAX_TRACKED_FRAMES = 500;
const MAX_DAILY_KEYS = 90;
const MAX_MONTHLY_KEYS = 24;

const wibDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function getWibDateKeys(date = new Date()) {
  const parts = wibDateFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value || "1970";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return {
    dayKey: `${year}-${month}-${day}`,
    monthKey: `${year}-${month}`,
  };
}

export function isValidFrameId(frameId) {
  return typeof frameId === "string" && FRAME_ID_REGEX.test(frameId);
}

function sanitizeName(name, fallbackId) {
  if (typeof name === "string") {
    const trimmed = name.trim().slice(0, 100);
    if (trimmed) return trimmed;
  }
  return String(fallbackId || "Frame");
}

function sanitizeCounterMap(raw, keyRegex, maxKeys) {
  const out = Object.create(null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const validKeys = Object.keys(raw)
    .filter((k) => keyRegex.test(k))
    .sort()
    .slice(-maxKeys);
  for (const k of validKeys) {
    const n = Number(raw[k]);
    if (Number.isFinite(n) && n >= 0) {
      out[k] = Math.floor(n);
    }
  }
  return out;
}

function pruneRecordCounters(record) {
  const dailyKeys = Object.keys(record.daily).sort();
  if (dailyKeys.length > MAX_DAILY_KEYS) {
    for (const k of dailyKeys.slice(0, dailyKeys.length - MAX_DAILY_KEYS)) {
      delete record.daily[k];
    }
  }

  const monthlyKeys = Object.keys(record.monthly).sort();
  if (monthlyKeys.length > MAX_MONTHLY_KEYS) {
    for (const k of monthlyKeys.slice(0, monthlyKeys.length - MAX_MONTHLY_KEYS)) {
      delete record.monthly[k];
    }
  }
}

let hydrated = false;
let hydratePromise = null;
let writeQueue = Promise.resolve();
let persistTimer = null;

// { frames: Object.create(null) } -> frames[id] = { name, total, daily, monthly, lastUsedAt }
let store = {
  frames: Object.create(null),
};

async function hydrateStore() {
  if (hydrated) return;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      const content = await fs.readFile(STATS_FILE, "utf-8");
      const parsed = JSON.parse(content);
      const framesMap = Object.create(null);
      const rawFrames =
        parsed?.frames && typeof parsed.frames === "object" && !Array.isArray(parsed.frames)
          ? parsed.frames
          : {};

      let count = 0;
      for (const [id, raw] of Object.entries(rawFrames)) {
        if (count >= MAX_TRACKED_FRAMES) break;
        if (!isValidFrameId(id) || !raw || typeof raw !== "object") continue;
        const totalNum = Number(raw.total);
        const total = Number.isFinite(totalNum) && totalNum >= 0 ? Math.floor(totalNum) : 0;
        const lastUsedAt =
          typeof raw.lastUsedAt === "string" && !Number.isNaN(Date.parse(raw.lastUsedAt))
            ? raw.lastUsedAt
            : null;
        framesMap[id] = {
          name: sanitizeName(raw.name, id),
          total,
          daily: sanitizeCounterMap(raw.daily, DAY_KEY_REGEX, MAX_DAILY_KEYS),
          monthly: sanitizeCounterMap(raw.monthly, MONTH_KEY_REGEX, MAX_MONTHLY_KEYS),
          lastUsedAt,
        };
        count += 1;
      }

      store = { frames: framesMap };
      logVerbose("FrameStats", "Hydrated frame usage stats from disk", {
        trackedFrames: count,
      });
    } catch (err) {
      if (err?.code !== "ENOENT") {
        logWarn("FrameStats", "Starting with fresh frame usage stats", {
          reason: err?.code || err?.message,
        });
      }
      store = { frames: Object.create(null) };
    } finally {
      hydrated = true;
    }
  })();

  return hydratePromise;
}

function buildSnapshot() {
  const frames = {};
  for (const [id, rec] of Object.entries(store.frames)) {
    frames[id] = {
      name: rec.name,
      total: rec.total,
      daily: { ...rec.daily },
      monthly: { ...rec.monthly },
      lastUsedAt: rec.lastUsedAt || null,
    };
  }
  return { frames };
}

function writeSnapshotAtomic(snapshot) {
  writeQueue = writeQueue
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true }).catch(() => {});
      const tmpPath = `${STATS_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2));
      await fs.rename(tmpPath, STATS_FILE);
    })
    .catch((err) => {
      logWarn("FrameStats", "Failed persisting frame usage stats", {
        error: err?.message,
      });
    });
  return writeQueue;
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    writeSnapshotAtomic(buildSnapshot());
  }, 500);
}

/**
 * Mencatat satu penggunaan frame/layout selesai (sesi final terunggah).
 */
export async function recordFrameUsage({ layoutId, layoutName }) {
  if (!isValidFrameId(layoutId)) {
    return { recorded: false };
  }
  await hydrateStore();

  const now = new Date();
  const { dayKey, monthKey } = getWibDateKeys(now);
  const safeName = sanitizeName(layoutName, layoutId);

  let record = store.frames[layoutId];
  if (!record) {
    const existingIds = Object.keys(store.frames);
    if (existingIds.length >= MAX_TRACKED_FRAMES) {
      // Buang entri paling jarang / paling lama dipakai
      existingIds.sort((a, b) => (store.frames[a].total || 0) - (store.frames[b].total || 0));
      delete store.frames[existingIds[0]];
    }
    record = {
      name: safeName,
      total: 0,
      daily: Object.create(null),
      monthly: Object.create(null),
      lastUsedAt: null,
    };
    store.frames[layoutId] = record;
  }

  record.name = safeName;
  record.total += 1;
  record.daily[dayKey] = (record.daily[dayKey] || 0) + 1;
  record.monthly[monthKey] = (record.monthly[monthKey] || 0) + 1;
  record.lastUsedAt = now.toISOString();
  pruneRecordCounters(record);
  schedulePersist();

  return {
    recorded: true,
    layoutId,
    total: record.total,
  };
}

/**
 * Mengambil ringkasan statistik penggunaan frame untuk Admin Panel.
 * Menggabungkan frame aktif dari dataStore dengan histori frame-stats.json.
 */
export async function getFrameStats(currentLayouts = []) {
  await hydrateStore();

  const now = new Date();
  const { dayKey, monthKey } = getWibDateKeys(now);

  const layoutMap = new Map();
  if (Array.isArray(currentLayouts)) {
    for (const layout of currentLayouts) {
      if (layout && isValidFrameId(layout.id)) {
        layoutMap.set(layout.id, layout);
      }
    }
  }

  const allIds = new Set([...layoutMap.keys(), ...Object.keys(store.frames)]);
  const frames = [];
  let totalToday = 0;
  let totalThisMonth = 0;
  let totalAllTime = 0;

  for (const id of allIds) {
    const activeLayout = layoutMap.get(id) || null;
    const rec = store.frames[id] || null;
    const today = rec?.daily?.[dayKey] || 0;
    const thisMonth = Math.max(today, rec?.monthly?.[monthKey] || 0);
    const allTime = Math.max(thisMonth, rec?.total || 0);

    // Abaikan frame yang sudah dihapus dan tidak punya histori sama sekali
    if (!activeLayout && allTime === 0) continue;

    totalToday += today;
    totalThisMonth += thisMonth;
    totalAllTime += allTime;

    frames.push({
      id,
      name: activeLayout?.name ? sanitizeName(activeLayout.name, id) : sanitizeName(rec?.name, id),
      paperSize: activeLayout?.paperSize || null,
      requiredShots:
        typeof activeLayout?.requiredShots === "number"
          ? activeLayout.requiredShots
          : Array.isArray(activeLayout?.slots)
          ? activeLayout.slots.length
          : null,
      deleted: !activeLayout,
      today,
      thisMonth,
      allTime,
      lastUsedAt: rec?.lastUsedAt || null,
    });
  }

  frames.sort((a, b) => {
    if (b.allTime !== a.allTime) return b.allTime - a.allTime;
    if (b.thisMonth !== a.thisMonth) return b.thisMonth - a.thisMonth;
    if (b.today !== a.today) return b.today - a.today;
    return a.name.localeCompare(b.name, "id-ID");
  });

  return {
    todayDate: dayKey,
    currentMonth: monthKey,
    updatedAt: now.toISOString(),
    activeFrameCount: layoutMap.size,
    totals: {
      today: totalToday,
      thisMonth: totalThisMonth,
      allTime: totalAllTime,
    },
    frames,
  };
}

/**
 * Mengatur ulang seluruh statistik penggunaan frame (dipicu dari Admin Panel).
 */
export async function resetFrameStats() {
  await hydrateStore();
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  store = { frames: Object.create(null) };
  await writeSnapshotAtomic(buildSnapshot());
  return { reset: true };
}
