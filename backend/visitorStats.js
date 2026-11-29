import fs from "fs/promises";
import path from "path";
import { logVerbose, logWarn } from "./logger.js";

/**
 * visitorStats.js
 * Pelacakan statistik pengunjung ringan (Hari Ini, Bulan Ini, dan Online)
 * berbasis Asia/Jakarta (WIB) dengan penyimpanan persisten atomik di DATA_DIR.
 */

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const STATS_FILE = path.join(DATA_DIR, "visitor-stats.json");

const VISITOR_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
const ONLINE_TTL_MS = 60 * 1000; // 60 detik tanpa heartbeat -> dianggap offline
const MAX_ONLINE_ENTRIES = 5000;
const MAX_DAILY_SEEN_IDS = 50000;
const MAX_DAILY_KEYS = 90;
const MAX_MONTHLY_KEYS = 24;

const wibDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jakarta",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function getWibDateKeys(date = new Date()) {
  // Format "YYYY-MM-DD" in Asia/Jakarta
  const parts = wibDateFormatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value || "1970";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return {
    dayKey: `${year}-${month}-${day}`,
    monthKey: `${year}-${month}`,
  };
}

export function isValidVisitorId(visitorId) {
  return typeof visitorId === "string" && VISITOR_ID_REGEX.test(visitorId);
}

// In-memory state (lazily hydrated from disk once)
let hydrated = false;
let hydratePromise = null;
let writeQueue = Promise.resolve();
let persistTimer = null;

// Persisted structure
let store = {
  daily: Object.create(null), // { "YYYY-MM-DD": number }
  monthly: Object.create(null), // { "YYYY-MM": number }
  lastDayKey: "",
  todaySeenIds: new Set(),
};

// Volatile online presence: Map<visitorId, lastSeenTimestampMs>
const onlineVisitors = new Map();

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

function ensureCurrentDay(dayKey) {
  if (store.lastDayKey !== dayKey) {
    store.lastDayKey = dayKey;
    store.todaySeenIds = new Set();
  }
}

function pruneOldCounters() {
  const dailyKeys = Object.keys(store.daily).sort();
  if (dailyKeys.length > MAX_DAILY_KEYS) {
    const toRemove = dailyKeys.slice(0, dailyKeys.length - MAX_DAILY_KEYS);
    for (const k of toRemove) delete store.daily[k];
  }

  const monthlyKeys = Object.keys(store.monthly).sort();
  if (monthlyKeys.length > MAX_MONTHLY_KEYS) {
    const toRemove = monthlyKeys.slice(0, monthlyKeys.length - MAX_MONTHLY_KEYS);
    for (const k of toRemove) delete store.monthly[k];
  }
}

function pruneOnlineVisitors(now = Date.now()) {
  for (const [id, lastSeen] of onlineVisitors.entries()) {
    if (now - lastSeen > ONLINE_TTL_MS) {
      onlineVisitors.delete(id);
    }
  }
}

async function hydrateStore() {
  if (hydrated) return;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    const { dayKey } = getWibDateKeys();
    try {
      const content = await fs.readFile(STATS_FILE, "utf-8");
      const parsed = JSON.parse(content);
      const daily = sanitizeCounterMap(parsed?.daily, /^\d{4}-\d{2}-\d{2}$/, MAX_DAILY_KEYS);
      const monthly = sanitizeCounterMap(parsed?.monthly, /^\d{4}-\d{2}$/, MAX_MONTHLY_KEYS);
      const lastDayKey =
        typeof parsed?.lastDayKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastDayKey)
          ? parsed.lastDayKey
          : dayKey;

      const seenSet = new Set();
      if (lastDayKey === dayKey && Array.isArray(parsed?.todaySeenIds)) {
        for (const id of parsed.todaySeenIds) {
          if (seenSet.size >= MAX_DAILY_SEEN_IDS) break;
          if (isValidVisitorId(id)) seenSet.add(id);
        }
      }

      store = {
        daily,
        monthly,
        lastDayKey: dayKey,
        todaySeenIds: lastDayKey === dayKey ? seenSet : new Set(),
      };
      logVerbose("VisitorStats", "Hydrated visitor stats from disk", {
        today: store.daily[dayKey] || 0,
      });
    } catch (err) {
      if (err?.code !== "ENOENT") {
        logWarn("VisitorStats", "Starting with fresh visitor stats", {
          reason: err?.code || err?.message,
        });
      }
      store = {
        daily: Object.create(null),
        monthly: Object.create(null),
        lastDayKey: dayKey,
        todaySeenIds: new Set(),
      };
    } finally {
      hydrated = true;
    }
  })();

  return hydratePromise;
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const snapshot = {
      daily: { ...store.daily },
      monthly: { ...store.monthly },
      lastDayKey: store.lastDayKey,
      todaySeenIds: Array.from(store.todaySeenIds),
    };

    writeQueue = writeQueue
      .then(async () => {
        await fs.mkdir(DATA_DIR, { recursive: true }).catch(() => {});
        const tmpPath = `${STATS_FILE}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmpPath, JSON.stringify(snapshot, null, 2));
        await fs.rename(tmpPath, STATS_FILE);
      })
      .catch((err) => {
        logWarn("VisitorStats", "Failed persisting visitor stats", {
          error: err?.message,
        });
      });
  }, 800);
}

/**
 * Mencatat detak jantung (heartbeat) pengunjung aktif & menghitung kunjungan unik harian.
 */
export async function recordVisitorHeartbeat(visitorId) {
  await hydrateStore();

  const now = Date.now();
  const { dayKey, monthKey } = getWibDateKeys(new Date(now));
  ensureCurrentDay(dayKey);
  pruneOnlineVisitors(now);

  // Perbarui kehadiran online (dengan batas aman kapasitas Map)
  if (!onlineVisitors.has(visitorId) && onlineVisitors.size >= MAX_ONLINE_ENTRIES) {
    const oldestKey = onlineVisitors.keys().next().value;
    if (oldestKey) onlineVisitors.delete(oldestKey);
  }
  onlineVisitors.delete(visitorId);
  onlineVisitors.set(visitorId, now);

  // Hitung sebagai pengunjung unik hari ini jika belum tercatat pada tanggal WIB hari ini
  if (!store.todaySeenIds.has(visitorId)) {
    if (store.todaySeenIds.size < MAX_DAILY_SEEN_IDS) {
      store.todaySeenIds.add(visitorId);
    }
    store.daily[dayKey] = (store.daily[dayKey] || 0) + 1;
    store.monthly[monthKey] = (store.monthly[monthKey] || 0) + 1;
    pruneOldCounters();
    schedulePersist();
  }

  return {
    ok: true,
    online: onlineVisitors.size,
  };
}

/**
 * Menghapus pengunjung dari daftar online saat tab/halaman ditutup.
 */
export function recordVisitorLeave(visitorId) {
  if (isValidVisitorId(visitorId)) {
    onlineVisitors.delete(visitorId);
  }
}

/**
 * Mengambil ringkasan statistik untuk ditampilkan di Admin Panel -> Settings.
 */
export async function getVisitorStats() {
  await hydrateStore();

  const now = Date.now();
  const { dayKey, monthKey } = getWibDateKeys(new Date(now));
  ensureCurrentDay(dayKey);
  pruneOnlineVisitors(now);

  const today = store.daily[dayKey] || 0;
  const thisMonth = Math.max(today, store.monthly[monthKey] || 0);

  return {
    online: onlineVisitors.size,
    today,
    thisMonth,
    todayDate: dayKey,
    currentMonth: monthKey,
    updatedAt: new Date(now).toISOString(),
  };
}
