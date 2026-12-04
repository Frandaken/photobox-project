import React, { useEffect, useState, useRef } from "react";
import { prepareBackgroundImageFile } from "../utils/compositor.js";
import {
  PRESET_CATEGORIES,
  buildPresetPayload,
  downloadPresetJson,
  parsePresetJsonText,
  analyzePresetConflicts,
  mergeCategoryItems,
} from "../utils/presetIO.js";
import { createLogger } from "../utils/logger.js";
import { getStoredBoothMode, setStoredBoothMode } from "../utils/boothMode.js";
import {
  BOOTH_NAME_TOKEN,
  TEXT_FONT_OPTIONS,
  createDefaultQrElement,
  createDefaultTextElement,
} from "../utils/layoutElements.js";
import {
  IconSliders,
  IconLayout,
  IconServer,
  IconCloud,
  IconHardDrive,
  IconPalette,
  IconSparkles,
  IconActivity,
  IconRefresh,
  IconRotateCcw,
  IconChevronUp,
  IconChevronDown,
  IconAlert,
  IconPlus,
  IconTrash,
  IconUpload,
  IconDownload,
  IconImagePlus,
  IconCheck,
  IconClose,
  IconExternal,
  IconSettings,
  IconBarChart,
} from "./BoothIcons.jsx";
import InteractiveFrameEditor, {
  LayerMiniPreview,
} from "./InteractiveFrameEditor.jsx";

const log = createLogger("AdminPanel");

const SECTION_META = {
  layouts: {
    navLabel: "Frame & Layout",
    breadcrumb: "Frame & Layout",
    title: "Kelola Frame & Layout",
    subtitle:
      "Atur ukuran kertas, unggah overlay PNG transparan, dan susun slot foto, QR Nextcloud, serta teks kustom.",
  },
  storage: {
    navLabel: "Penyimpanan",
    breadcrumb: "Status Penyimpanan",
    title: "Status Penyimpanan",
    subtitle:
      "Pantau koneksi Nextcloud WebDAV, penyimpanan lokal fail-safe, dan uji unggahan gambar.",
  },
  backgrounds: {
    navLabel: "Background",
    breadcrumb: "Tema Background",
    title: "Tema Background",
    subtitle:
      "Tambahkan warna polos atau gambar latar yang otomatis menyesuaikan rasio tiap frame.",
  },
  stickers: {
    navLabel: "Stiker",
    breadcrumb: "Koleksi Stiker",
    title: "Koleksi Stiker",
    subtitle:
      "Kelola aset stiker transparan PNG, WebP, atau SVG yang tersedia di layar dekorasi tamu.",
  },
  stats: {
    navLabel: "Statistik",
    breadcrumb: "Statistik Penggunaan",
    title: "Statistik Pengunjung & Frame",
    subtitle:
      "Pantau jumlah pengunjung dan frame mana yang paling sering digunakan oleh tamu.",
  },
  settings: {
    navLabel: "Settings",
    breadcrumb: "Settings",
    title: "Settings",
    subtitle:
      "Atur logo dan nama photobox yang ditampilkan pada layar utama (idle page).",
  },
};

const PAPER_PRESETS = [
  { key: "strip-2x6", label: "Strip 2×6", dims: "600×1800" },
  { key: "4r-portrait", label: "4R Tegak", dims: "1200×1800" },
  { key: "4r-landscape", label: "4R Lebar", dims: "1800×1200" },
  { key: "3r-portrait", label: "3R", dims: "900×1200" },
  { key: "square", label: "Square 1:1", dims: "1200×1200" },
];

export default function AdminPanel({ token, onClose, onSettingsChange }) {
  const [status, setStatus] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);

  const [layouts, setLayouts] = useState([]);
  const [frameGroups, setFrameGroups] = useState([]);
  const [backgrounds, setBackgrounds] = useState([]);
  const [stickers, setStickers] = useState([]);
  const [settings, setSettings] = useState(() => ({
    boothName: "Photobox",
    logoUrl: null,
    mode: getStoredBoothMode(),
    maxPhotos: 15,
  }));
  const [savingSettings, setSavingSettings] = useState(false);
  const [visitorStats, setVisitorStats] = useState(null);
  const [visitorStatsLoading, setVisitorStatsLoading] = useState(false);
  const [frameStats, setFrameStats] = useState(null);
  const [frameStatsLoading, setFrameStatsLoading] = useState(false);
  const [frameStatsPeriod, setFrameStatsPeriod] = useState("allTime"); // allTime | thisMonth | today
  const [resetFrameStatsConfirm, setResetFrameStatsConfirm] = useState(false);
  const [resettingFrameStats, setResettingFrameStats] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const [activeTab, setActiveTab] = useState("layouts");
  const [layoutsSubTab, setLayoutsSubTab] = useState("frames"); // frames | groups
  const [createGroupModal, setCreateGroupModal] = useState(null);
  const [selectedLayoutId, setSelectedLayoutId] = useState(null);
  const [selectedFrameItem, setSelectedFrameItem] = useState({
    kind: "slot",
    index: 0,
  });
  const layoutsRef = useRef([]);
  layoutsRef.current = layouts;
  const frameGroupsRef = useRef([]);
  frameGroupsRef.current = frameGroups;

  // Modal impor preset JSON & resolusi bentrok (timpa vs duplikat)
  const [importModal, setImportModal] = useState(null);
  const presetImportInputRef = useRef(null);

  // Modal konfirmasi pulihkan bawaan (pengganti window.confirm)
  const [resetConfirm, setResetConfirm] = useState(null);
  const [resetting, setResetting] = useState(false);

  // Ping Nextcloud & Uji Upload Gambar (Lokal + Nextcloud)
  const [pingLoading, setPingLoading] = useState(false);
  const [pingResult, setPingResult] = useState(null);
  const [testImage, setTestImage] = useState(null);
  const [testUploadLoading, setTestUploadLoading] = useState(false);
  const [testUploadTarget, setTestUploadTarget] = useState(null);
  const [testUploadResult, setTestUploadResult] = useState(null);
  const testUploadInputRef = useRef(null);

  const authHeaders = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };

  const flashSaved = (text = "Perubahan tersimpan", tone = "ok") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ text, tone });
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const fetchJsonSafe = async (url, options = {}, retries = 2) => {
    let lastError;
    const method = options.method || "GET";
    for (let attempt = 0; attempt <= retries; attempt++) {
      const startMs = Date.now();
      try {
        log.debug(`${method} ${url} (attempt ${attempt + 1}/${retries + 1})`);
        const res = await fetch(url, { cache: "no-store", ...options });
        const text = await res.text();
        if (!res.ok) {
          let errMsg = `HTTP ${res.status}`;
          if (text.trim()) {
            try {
              const parsedErr = JSON.parse(text);
              if (parsedErr?.error) errMsg = parsedErr.error;
            } catch {}
          }
          throw new Error(errMsg);
        }
        if (!text.trim()) {
          throw new Error("Respons server kosong");
        }
        const parsed = JSON.parse(text);
        log.debug(`${method} ${url} OK`, {
          status: res.status,
          bytes: text.length,
          durationMs: Date.now() - startMs,
        });
        return parsed;
      } catch (err) {
        lastError = err;
        log.warn(`${method} ${url} failed (attempt ${attempt + 1})`, {
          error: err?.message,
          durationMs: Date.now() - startMs,
        });
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        }
      }
    }
    throw lastError;
  };

  const loadStatus = async () => {
    setStatusLoading(true);
    try {
      const data = await fetchJsonSafe("/api/admin/status", {
        headers: authHeaders,
      });
      log.info("Loaded storage status", {
        localActive: data?.local?.active,
        nextcloudConfigured: data?.nextcloud?.configured,
        nextcloudConnected: data?.nextcloud?.connected,
      });
      setStatus(data);
    } catch (err) {
      log.warn("Failed to load storage status", { error: err?.message });
      setStatus({ error: "Gagal terhubung ke backend" });
    } finally {
      setStatusLoading(false);
    }
  };

  const isSafeHttpUrl = (raw) => {
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  };

  const handlePingNextcloud = async () => {
    setPingLoading(true);
    try {
      const data = await fetchJsonSafe(
        "/api/admin/storage/ping",
        {
          method: "POST",
          headers: authHeaders,
        },
        0
      );
      setPingResult(data);
      if (data?.configured) {
        setStatus((prev) => ({
          ...(prev || {}),
          nextcloud: {
            configured: true,
            connected: Boolean(data.authenticated),
            url: data.url,
            detail: data.detail,
          },
        }));
      }
      if (data?.authenticated) {
        flashSaved(`Ping Nextcloud berhasil (${data.latencyMs} ms)`, "ok");
      } else if (data?.reachable) {
        flashSaved(
          `Server merespons (${data.latencyMs} ms), periksa kredensial WebDAV`,
          "warn"
        );
      } else {
        flashSaved("Ping Nextcloud gagal", "error");
      }
    } catch (err) {
      log.warn("Ping Nextcloud request failed", { error: err?.message });
      setPingResult({
        configured: true,
        reachable: false,
        authenticated: false,
        detail:
          err?.message || "Gagal menghubungi backend untuk ping Nextcloud",
        checkedAt: new Date().toISOString(),
      });
      flashSaved("Gagal melakukan ping Nextcloud", "error");
    } finally {
      setPingLoading(false);
    }
  };

  const handleSelectTestImage = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      flashSaved("Pilih file gambar PNG, JPG, WebP, atau GIF", "warn");
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => flashSaved("Gagal membaca file gambar uji", "error");
    reader.onload = () => {
      const dataUrl = reader.result;
      if (typeof dataUrl !== "string") return;
      setTestImage({
        dataUrl,
        name: file.name,
        sizeKB: Math.max(1, Math.round(file.size / 1024)),
      });
    };
    reader.readAsDataURL(file);
  };

  const generateDefaultTestImageDataUrl = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 400;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#13151F";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#FFCA3A";
    ctx.fillRect(24, 24, canvas.width - 48, 12);
    ctx.fillStyle = "#F7F8FA";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("PHOTOBOX STORAGE TEST", 40, 120);
    ctx.fillStyle = "#A6AEC4";
    ctx.font = "20px monospace";
    ctx.fillText(`Waktu: ${new Date().toLocaleString("id-ID")}`, 40, 180);
    ctx.fillText("Target: Lokal + Nextcloud WebDAV", 40, 220);
    ctx.fillStyle = "#34D399";
    ctx.font = "bold 18px monospace";
    ctx.fillText("STATUS: OK", 40, 320);
    return canvas.toDataURL("image/jpeg", 0.9);
  };

  const handleRunStorageTestUpload = async (target = "both") => {
    setTestUploadLoading(true);
    setTestUploadTarget(target);
    try {
      const imageDataUrl =
        testImage?.dataUrl || generateDefaultTestImageDataUrl();
      const data = await fetchJsonSafe(
        "/api/admin/storage/test-upload",
        {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ target, imageDataUrl }),
        },
        0
      );
      setTestUploadResult(data);

      const localOk = !data.local?.attempted || data.local?.ok;
      const ncOk = !data.nextcloud?.attempted || data.nextcloud?.ok;
      if (localOk && ncOk) {
        flashSaved("Tes unggah gambar berhasil", "ok");
      } else if (
        data.local?.ok &&
        data.nextcloud?.attempted &&
        !data.nextcloud?.ok
      ) {
        flashSaved("Lokal berhasil, Nextcloud gagal", "warn");
      } else {
        flashSaved("Sebagian atau semua tes unggah gagal", "error");
      }
    } catch (err) {
      log.warn("Storage test upload failed", { error: err?.message });
      setTestUploadResult({
        error: err?.message || "Gagal menjalankan tes unggah ke server",
        testedAt: new Date().toISOString(),
      });
      flashSaved(err?.message || "Gagal melakukan tes unggah", "error");
    } finally {
      setTestUploadLoading(false);
      setTestUploadTarget(null);
    }
  };

  const loadAll = async () => {
    setLoadingData(true);
    try {
      const [layoutsData, groupsData, bgData, stickersData, settingsData] =
        await Promise.all([
          fetchJsonSafe("/api/layouts"),
          fetchJsonSafe("/api/frame-groups").catch(() => []),
          fetchJsonSafe("/api/backgrounds"),
          fetchJsonSafe("/api/stickers"),
          fetchJsonSafe("/api/settings").catch(() => ({
            boothName: "Photobox",
            logoUrl: null,
            mode: "normal",
            maxPhotos: 15,
          })),
        ]);

      const safeLayouts = Array.isArray(layoutsData) ? layoutsData : [];
      const safeGroups = Array.isArray(groupsData) ? groupsData : [];
      const safeBgs = Array.isArray(bgData) ? bgData : [];
      const safeStickers = Array.isArray(stickersData) ? stickersData : [];
      const parsedMaxPhotos = Number(settingsData?.maxPhotos);
      const safeMaxPhotos =
        settingsData?.maxPhotos !== undefined &&
        settingsData?.maxPhotos !== null &&
        Number.isFinite(parsedMaxPhotos) &&
        parsedMaxPhotos >= 0
          ? Math.floor(parsedMaxPhotos)
          : 15;
      const safeSettings = {
        boothName:
          typeof settingsData?.boothName === "string" &&
          settingsData.boothName.trim()
            ? settingsData.boothName.trim()
            : "Photobox",
        logoUrl:
          typeof settingsData?.logoUrl === "string" && settingsData.logoUrl
            ? settingsData.logoUrl
            : null,
        mode: getStoredBoothMode(),
        maxPhotos: safeMaxPhotos,
      };

      log.info("Loaded admin catalog", {
        layouts: safeLayouts.length,
        frameGroups: safeGroups.length,
        backgrounds: safeBgs.length,
        stickers: safeStickers.length,
        boothName: safeSettings.boothName,
        hasLogo: Boolean(safeSettings.logoUrl),
        mode: safeSettings.mode,
        maxPhotos: safeSettings.maxPhotos,
      });

      setLayouts(safeLayouts);
      setFrameGroups(safeGroups);
      setBackgrounds(safeBgs);
      setStickers(safeStickers);
      setSettings(safeSettings);
      onSettingsChange?.(safeSettings);
      if (safeLayouts.length > 0 && !selectedLayoutId) {
        setSelectedLayoutId(safeLayouts[0].id);
      }
    } catch (err) {
      log.warn("Gagal memuat data admin", {
        error: err?.message || String(err),
      });
    } finally {
      setLoadingData(false);
    }
  };

  const loadVisitorStats = async (silent = false) => {
    if (!silent) setVisitorStatsLoading(true);
    try {
      const data = await fetchJsonSafe(
        "/api/admin/visitor-stats",
        { headers: authHeaders },
        0
      );
      if (data && typeof data === "object") {
        setVisitorStats(data);
      }
    } catch (err) {
      log.warn("Gagal memuat statistik pengunjung", {
        error: err?.message || String(err),
      });
    } finally {
      if (!silent) setVisitorStatsLoading(false);
    }
  };

  const loadFrameStats = async (silent = false) => {
    if (!silent) setFrameStatsLoading(true);
    try {
      const data = await fetchJsonSafe(
        "/api/admin/frame-stats",
        { headers: authHeaders },
        0
      );
      if (data && typeof data === "object") {
        setFrameStats(data);
      }
    } catch (err) {
      log.warn("Gagal memuat statistik penggunaan frame", {
        error: err?.message || String(err),
      });
    } finally {
      if (!silent) setFrameStatsLoading(false);
    }
  };

  const handleResetFrameStats = async () => {
    setResettingFrameStats(true);
    try {
      const data = await fetchJsonSafe(
        "/api/admin/frame-stats",
        {
          method: "DELETE",
          headers: authHeaders,
        },
        0
      );
      if (data?.stats) {
        setFrameStats(data.stats);
      } else {
        await loadFrameStats(true);
      }
      setResetFrameStatsConfirm(false);
      flashSaved("Statistik penggunaan frame diatur ulang", "ok");
    } catch (err) {
      log.warn("Gagal mengatur ulang statistik frame", {
        error: err?.message || String(err),
      });
      flashSaved("Gagal mengatur ulang statistik frame", "error");
    } finally {
      setResettingFrameStats(false);
    }
  };

  useEffect(() => {
    loadStatus();
    loadAll();
    loadVisitorStats();
    loadFrameStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTab !== "settings" && activeTab !== "stats") return;
    loadVisitorStats(true);
    if (activeTab === "stats") {
      loadFrameStats(true);
    }
    const intervalId = setInterval(() => {
      if (!document.hidden) {
        loadVisitorStats(true);
        if (activeTab === "stats") {
          loadFrameStats(true);
        }
      }
    }, 15000);
    return () => clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const saveLayouts = async (next, successMsg = "Perubahan layout tersimpan") => {
    layoutsRef.current = next;
    setLayouts(next);
    try {
      const res = await fetch("/api/admin/layouts", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      flashSaved(successMsg, "ok");
      loadFrameStats(true);
    } catch {
      flashSaved("Gagal menyimpan ke server", "error");
    }
  };

  const saveFrameGroups = async (
    next,
    successMsg = "Perubahan grup frame tersimpan"
  ) => {
    frameGroupsRef.current = next;
    setFrameGroups(next);
    try {
      const data = await fetchJsonSafe(
        "/api/admin/frame-groups",
        {
          method: "PUT",
          headers: authHeaders,
          body: JSON.stringify(next),
        },
        0
      );
      if (Array.isArray(data?.groups)) {
        frameGroupsRef.current = data.groups;
        setFrameGroups(data.groups);
      }
      flashSaved(successMsg, "ok");
      return true;
    } catch (err) {
      log.warn("Failed saving frame groups", { error: err?.message });
      flashSaved("Gagal menyimpan grup frame", "error");
      return false;
    }
  };

  const saveBackgrounds = async (
    next,
    successMsg = "Perubahan background tersimpan"
  ) => {
    setBackgrounds(next);
    try {
      const res = await fetch("/api/admin/backgrounds", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      flashSaved(successMsg, "ok");
    } catch (err) {
      log.warn("Failed saving backgrounds", { error: err?.message });
      flashSaved("Gagal menyimpan ke server", "error");
    }
  };

  const handleUploadNewBackgroundImages = async (e) => {
    const files = Array.from(e.target.files || []).filter((f) =>
      f.type?.startsWith("image/")
    );
    e.target.value = "";
    if (!files.length) return;

    try {
      const preparedList = await Promise.all(
        files.map((file) => prepareBackgroundImageFile(file, 2000))
      );
      const added = preparedList.map((item, idx) => ({
        id: `bg-img-${Date.now()}-${idx}`,
        name: item.name || "Latar Gambar",
        thumbColor: "#1C2030",
        imageUrl: item.dataUrl,
        fitMode: "cover",
        imageWidth: item.width || undefined,
        imageHeight: item.height || undefined,
      }));
      await saveBackgrounds(
        [...backgrounds, ...added],
        added.length > 1
          ? `${added.length} gambar background ditambahkan`
          : "Gambar background ditambahkan"
      );
    } catch (err) {
      log.warn("Failed uploading background image(s)", { error: err?.message });
      flashSaved(err?.message || "Gagal memproses gambar background", "error");
    }
  };

  const handleReplaceBackgroundImage = async (bgId, e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const item = await prepareBackgroundImageFile(file, 2000);
      const next = backgrounds.map((b) =>
        b.id === bgId
          ? {
              ...b,
              imageUrl: item.dataUrl,
              fitMode: b.fitMode || "cover",
              imageWidth: item.width || undefined,
              imageHeight: item.height || undefined,
            }
          : b
      );
      await saveBackgrounds(next, "Gambar background diperbarui");
    } catch (err) {
      log.warn("Failed replacing background image", { error: err?.message });
      flashSaved(err?.message || "Gagal memproses gambar", "error");
    }
  };

  const saveStickers = async (next, successMsg = "Koleksi stiker tersimpan") => {
    setStickers(next);
    try {
      const res = await fetch("/api/admin/stickers", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      flashSaved(successMsg, "ok");
    } catch {
      flashSaved("Gagal menyimpan ke server", "error");
    }
  };

  const handleUploadSticker = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const aspect = img.naturalWidth / img.naturalHeight;
        const baseW = 220;
        const baseH = Math.round(baseW / aspect);

        const newSticker = {
          id: `custom-${Date.now()}`,
          name: file.name.replace(/\.[^/.]+$/, "").slice(0, 24) || "Stiker Baru",
          src: dataUrl,
          aspectRatio: aspect,
          width: baseW,
          height: baseH,
        };

        saveStickers([...stickers, newSticker], "Stiker baru ditambahkan");
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const saveSettings = async (
    next,
    successMsg = "Pengaturan photobox tersimpan"
  ) => {
    const parsedMax = Number(next?.maxPhotos);
    const normalizedMaxPhotos =
      next?.maxPhotos !== undefined &&
      next?.maxPhotos !== null &&
      next?.maxPhotos !== "" &&
      Number.isFinite(parsedMax) &&
      parsedMax >= 0
        ? Math.floor(parsedMax)
        : 15;
    const payload = {
      boothName:
        typeof next?.boothName === "string" && next.boothName.trim()
          ? next.boothName.trim().slice(0, 80)
          : "Photobox",
      logoUrl:
        typeof next?.logoUrl === "string" && next.logoUrl.trim()
          ? next.logoUrl.trim()
          : null,
      mode: next?.mode === "kiosk" ? "kiosk" : "normal",
      maxPhotos: normalizedMaxPhotos,
    };
    setSettings(payload);
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json().catch(() => null);
      const localMode = getStoredBoothMode();
      const saved = { ...(data?.settings || payload), mode: localMode };
      setSettings(saved);
      onSettingsChange?.(saved);
      flashSaved(successMsg, "ok");
    } catch (err) {
      log.warn("Failed saving booth settings", { error: err?.message });
      flashSaved("Gagal menyimpan pengaturan ke server", "error");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUploadLogo = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!/^image\/(png|jpeg|jpg|webp|gif|svg\+xml)$/i.test(file.type)) {
      flashSaved("Pilih file logo PNG, JPG, WebP, GIF, atau SVG", "warn");
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => flashSaved("Gagal membaca file logo", "error");
    reader.onload = () => {
      const rawDataUrl = reader.result;
      if (typeof rawDataUrl !== "string") return;

      // SVG langsung disimpan tanpa rasterisasi
      if (file.type === "image/svg+xml") {
        saveSettings({ ...settings, logoUrl: rawDataUrl }, "Logo photobox diperbarui");
        return;
      }

      // Raster: perkecil bila lebih besar dari 800px sambil menjaga transparansi PNG
      const img = new Image();
      img.onerror = () => flashSaved("Format gambar logo tidak dapat dibaca", "error");
      img.onload = () => {
        const maxSide = 800;
        let targetW = img.naturalWidth || 400;
        let targetH = img.naturalHeight || 400;
        if (targetW > maxSide || targetH > maxSide) {
          const scale = maxSide / Math.max(targetW, targetH);
          targetW = Math.max(1, Math.round(targetW * scale));
          targetH = Math.max(1, Math.round(targetH * scale));
          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const outMime = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
          const optimized = canvas.toDataURL(
            outMime,
            outMime === "image/jpeg" ? 0.92 : undefined
          );
          saveSettings({ ...settings, logoUrl: optimized }, "Logo photobox diperbarui");
        } else {
          saveSettings({ ...settings, logoUrl: rawDataUrl }, "Logo photobox diperbarui");
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    saveSettings({ ...settings, logoUrl: null }, "Logo photobox dihapus");
  };

  const handleToggleMode = (nextMode) => {
    const normalized = setStoredBoothMode(nextMode);
    if (settings.mode === normalized) return;
    const updated = { ...settings, mode: normalized };
    setSettings(updated);
    onSettingsChange?.(updated);
    flashSaved(
      normalized === "kiosk"
        ? "Mode Kiosk diaktifkan di perangkat ini"
        : "Mode Normal diaktifkan di perangkat ini",
      "ok"
    );
  };

  const requestResetDefaults = (type = "all") => {
    const label =
      type === "layouts"
        ? "frame & layout"
        : type === "backgrounds"
        ? "tema background"
        : type === "stickers"
        ? "koleksi stiker"
        : type === "settings"
        ? "pengaturan logo & nama"
        : "semua template";
    setResetConfirm({ type, label });
  };

  const confirmResetDefaults = async () => {
    if (!resetConfirm || resetting) return;
    setResetting(true);
    try {
      const data = await fetchJsonSafe("/api/admin/reset-defaults", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ type: resetConfirm.type }),
      });
      if (data.layouts && (resetConfirm.type === "all" || resetConfirm.type === "layouts")) {
        setLayouts(data.layouts);
        if (data.layouts.length > 0) setSelectedLayoutId(data.layouts[0].id);
      }
      if (
        data.frameGroups &&
        (resetConfirm.type === "all" ||
          resetConfirm.type === "layouts" ||
          resetConfirm.type === "frameGroups")
      ) {
        setFrameGroups(data.frameGroups);
      }
      if (data.backgrounds && (resetConfirm.type === "all" || resetConfirm.type === "backgrounds")) {
        setBackgrounds(data.backgrounds);
      }
      if (data.stickers && (resetConfirm.type === "all" || resetConfirm.type === "stickers")) {
        setStickers(data.stickers);
      }
      if (data.settings && (resetConfirm.type === "all" || resetConfirm.type === "settings")) {
        const defaultMode = setStoredBoothMode("normal");
        const nextSettings = { ...data.settings, mode: defaultMode };
        setSettings(nextSettings);
        onSettingsChange?.(nextSettings);
      }
      setResetConfirm(null);
      flashSaved("Pengaturan bawaan berhasil dipulihkan", "ok");
    } catch {
      flashSaved("Gagal memulihkan template bawaan", "error");
    } finally {
      setResetting(false);
    }
  };

  // --- Handlers Layout ---
  const activeLayout =
    layouts.find((l) => l.id === selectedLayoutId) || layouts[0];

  useEffect(() => {
    const slotCount = activeLayout?.slots?.length || 0;
    const elCount = activeLayout?.elements?.length || 0;
    if (!selectedFrameItem) return;
    if (selectedFrameItem.kind === "slot") {
      if (slotCount === 0) {
        setSelectedFrameItem(elCount > 0 ? { kind: "element", index: 0 } : null);
      } else if (selectedFrameItem.index >= slotCount) {
        setSelectedFrameItem({ kind: "slot", index: slotCount - 1 });
      }
    } else if (selectedFrameItem.kind === "element") {
      if (elCount === 0) {
        setSelectedFrameItem(slotCount > 0 ? { kind: "slot", index: 0 } : null);
      } else if (selectedFrameItem.index >= elCount) {
        setSelectedFrameItem({ kind: "element", index: elCount - 1 });
      }
    }
  }, [
    activeLayout?.id,
    activeLayout?.slots?.length,
    activeLayout?.elements?.length,
    selectedFrameItem,
  ]);

  const addLayout = () => {
    const newId = `frame-${Date.now()}`;
    const defaultGroupId =
      activeLayout?.groupId || frameGroupsRef.current[0]?.id || null;
    const newLayout = {
      id: newId,
      name: "Frame Baru",
      groupId: defaultGroupId,
      paperHint: "4R",
      canvasWidth: 1200,
      canvasHeight: 1800,
      requiredShots: 3,
      frameOverlayUrl: null,
      useBackground: true,
      slots: [
        { label: "Foto Pertama", x: 80, y: 80, width: 1040, height: 480 },
        { label: "Foto Kedua", x: 80, y: 620, width: 1040, height: 480 },
        { label: "Foto Ketiga", x: 80, y: 1160, width: 1040, height: 480 },
      ],
      elements: [],
    };
    const next = [...layouts, newLayout];
    setSelectedLayoutId(newId);
    setSelectedFrameItem({ kind: "slot", index: 0 });
    setLayoutsSubTab("frames");
    saveLayouts(next, "Frame baru dibuat");
  };

  const updateActiveLayoutField = (field, value) => {
    if (!activeLayout) return;
    const next = layouts.map((l) =>
      l.id === activeLayout.id ? { ...l, [field]: value } : l
    );
    layoutsRef.current = next;
    setLayouts(next);
  };

  const handleChangeActiveLayoutGroup = (groupIdValue) => {
    if (!activeLayout) return;
    const normalized = groupIdValue ? String(groupIdValue).trim() : null;
    const next = layouts.map((l) =>
      l.id === activeLayout.id ? { ...l, groupId: normalized } : l
    );
    saveLayouts(next, "Grup frame diperbarui");
  };

  const commitActiveLayout = () => {
    saveLayouts(layoutsRef.current);
  };

  const deleteActiveLayout = () => {
    if (layouts.length <= 1) {
      flashSaved("Minimal harus ada satu frame aktif", "warn");
      return;
    }
    const next = layouts.filter((l) => l.id !== activeLayout.id);
    setSelectedLayoutId(next[0].id);
    setSelectedFrameItem({ kind: "slot", index: 0 });
    saveLayouts(next, "Frame dihapus");
  };

  // --- Handlers Grup Frame ---
  const openCreateGroupModal = (assignToActiveLayout = false) => {
    setCreateGroupModal({
      name: "",
      description: "",
      thumbnailUrl: null,
      assignToActiveLayout,
      saving: false,
    });
  };

  const handleCreateGroupThumbUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const prepared = await prepareBackgroundImageFile(file, 960);
      setCreateGroupModal((prev) =>
        prev ? { ...prev, thumbnailUrl: prepared.dataUrl } : prev
      );
    } catch (err) {
      flashSaved(err?.message || "Gagal memproses thumbnail", "error");
    }
  };

  const handleSubmitCreateGroup = async (e) => {
    e?.preventDefault?.();
    if (!createGroupModal || createGroupModal.saving) return;
    const trimmedName = createGroupModal.name.trim();
    if (!trimmedName) {
      flashSaved("Nama grup tidak boleh kosong", "warn");
      return;
    }

    setCreateGroupModal((prev) => (prev ? { ...prev, saving: true } : prev));
    const slug = trimmedName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32);
    const newGroup = {
      id: `group-${slug || "custom"}-${Date.now().toString(36)}`,
      name: trimmedName.slice(0, 80),
      description: createGroupModal.description.trim().slice(0, 160),
      thumbnailUrl: createGroupModal.thumbnailUrl || null,
    };

    const nextGroups = [...frameGroupsRef.current, newGroup];
    const ok = await saveFrameGroups(nextGroups, `Grup "${newGroup.name}" dibuat`);
    if (ok && createGroupModal.assignToActiveLayout && activeLayout) {
      const nextLayouts = layoutsRef.current.map((l) =>
        l.id === activeLayout.id ? { ...l, groupId: newGroup.id } : l
      );
      await saveLayouts(nextLayouts, `Frame masuk ke grup "${newGroup.name}"`);
    }
    setCreateGroupModal(null);
  };

  const updateFrameGroupField = (groupId, field, value) => {
    const next = frameGroupsRef.current.map((g) =>
      g.id === groupId ? { ...g, [field]: value } : g
    );
    frameGroupsRef.current = next;
    setFrameGroups(next);
  };

  const commitFrameGroups = () => {
    const cleaned = frameGroupsRef.current.map((g) => ({
      ...g,
      name: (g.name || "").trim() || "Grup Tanpa Nama",
      description: (g.description || "").trim(),
    }));
    saveFrameGroups(cleaned);
  };

  const handleUploadGroupThumbnail = async (groupId, e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const prepared = await prepareBackgroundImageFile(file, 960);
      const next = frameGroupsRef.current.map((g) =>
        g.id === groupId ? { ...g, thumbnailUrl: prepared.dataUrl } : g
      );
      await saveFrameGroups(next, "Thumbnail grup diperbarui");
    } catch (err) {
      log.warn("Failed uploading group thumbnail", { error: err?.message });
      flashSaved(err?.message || "Gagal memproses thumbnail grup", "error");
    }
  };

  const handleRemoveGroupThumbnail = (groupId) => {
    const next = frameGroupsRef.current.map((g) =>
      g.id === groupId ? { ...g, thumbnailUrl: null } : g
    );
    saveFrameGroups(next, "Thumbnail grup dihapus");
  };

  const moveFrameGroup = (groupId, delta) => {
    const list = [...frameGroupsRef.current];
    const idx = list.findIndex((g) => g.id === groupId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(targetIdx, 0, moved);
    saveFrameGroups(list, "Urutan grup diperbarui");
  };

  const deleteFrameGroup = async (groupId) => {
    const nextGroups = frameGroupsRef.current.filter((g) => g.id !== groupId);
    await saveFrameGroups(nextGroups, "Grup frame dihapus");

    const hasAffectedLayouts = layoutsRef.current.some(
      (l) => l.groupId === groupId
    );
    if (hasAffectedLayouts) {
      const nextLayouts = layoutsRef.current.map((l) =>
        l.groupId === groupId ? { ...l, groupId: null } : l
      );
      await saveLayouts(nextLayouts, "Grup dihapus dan frame dilepas dari grup");
    }
  };

  const handleUploadFrameOverlay = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeLayout) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      const next = layoutsRef.current.map((l) =>
        l.id === activeLayout.id
          ? {
              ...l,
              frameOverlayUrl: dataUrl,
              useBackground:
                typeof l.useBackground === "boolean" ? l.useBackground : false,
            }
          : l
      );
      saveLayouts(next, "Template frame diunggah");
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveFrameOverlay = () => {
    if (!activeLayout) return;
    const next = layoutsRef.current.map((l) =>
      l.id === activeLayout.id
        ? { ...l, frameOverlayUrl: null, useBackground: true }
        : l
    );
    saveLayouts(next, "Template frame dihapus");
  };

  const handleToggleUseBackground = (checked) => {
    if (!activeLayout) return;
    const next = layoutsRef.current.map((l) =>
      l.id === activeLayout.id ? { ...l, useBackground: checked } : l
    );
    saveLayouts(
      next,
      checked
        ? "Pilihan background tamu diaktifkan"
        : "Background dinonaktifkan (frame penuh)"
    );
  };

  const handleChangeSlotLive = (slotIndex, updatedSlot, commitNow = false) => {
    const currentLayouts = layoutsRef.current;
    const currentActive =
      currentLayouts.find((l) => l.id === selectedLayoutId) || currentLayouts[0];
    if (!currentActive) return;
    const nextSlots = (currentActive.slots || []).map((s, i) =>
      i === slotIndex ? { ...s, ...updatedSlot } : s
    );
    const next = currentLayouts.map((l) =>
      l.id === currentActive.id ? { ...l, slots: nextSlots } : l
    );
    layoutsRef.current = next;
    setLayouts(next);
    if (commitNow) {
      saveLayouts(next, "Posisi slot diperbarui");
    }
  };

  const handleChangeElementLive = (
    elIndex,
    updatedElement,
    commitNow = false
  ) => {
    const currentLayouts = layoutsRef.current;
    const currentActive =
      currentLayouts.find((l) => l.id === selectedLayoutId) || currentLayouts[0];
    if (!currentActive) return;
    const nextElements = (currentActive.elements || []).map((el, i) =>
      i === elIndex ? { ...el, ...updatedElement } : el
    );
    const next = currentLayouts.map((l) =>
      l.id === currentActive.id ? { ...l, elements: nextElements } : l
    );
    layoutsRef.current = next;
    setLayouts(next);
    if (commitNow) {
      saveLayouts(next, "Posisi elemen diperbarui");
    }
  };

  const handleCommitSlots = () => {
    saveLayouts(layoutsRef.current, "Posisi elemen tersimpan");
  };

  const applyPaperPreset = (presetKey) => {
    if (!activeLayout) return;
    let w = activeLayout.canvasWidth;
    let h = activeLayout.canvasHeight;
    let paperHint = activeLayout.paperHint;

    if (presetKey === "strip-2x6") {
      w = 600;
      h = 1800;
      paperHint = "2x6 Strip";
    } else if (presetKey === "4r-portrait") {
      w = 1200;
      h = 1800;
      paperHint = "4R Portrait";
    } else if (presetKey === "4r-landscape") {
      w = 1800;
      h = 1200;
      paperHint = "4R Landscape";
    } else if (presetKey === "3r-portrait") {
      w = 900;
      h = 1200;
      paperHint = "3R Portrait";
    } else if (presetKey === "square") {
      w = 1200;
      h = 1200;
      paperHint = "Square 1:1";
    }

    const next = layouts.map((l) =>
      l.id === activeLayout.id
        ? { ...l, canvasWidth: w, canvasHeight: h, paperHint }
        : l
    );
    saveLayouts(next, `Preset ${paperHint} diterapkan`);
  };

  const addSlot = () => {
    if (!activeLayout) return;
    const currentSlots = activeLayout.slots || [];
    const slotIdx = currentSlots.length;
    const slotNames = [
      "Foto Pertama",
      "Foto Kedua",
      "Foto Ketiga",
      "Foto Keempat",
      "Foto Kelima",
      "Foto Keenam",
    ];
    const label = slotNames[slotIdx] || `Foto Ke-${slotIdx + 1}`;

    const safeHeightRange = Math.max(1, activeLayout.canvasHeight - 260);
    const newSlot = {
      label,
      x: 60,
      y: 60 + ((slotIdx * 200) % safeHeightRange),
      width: Math.min(300, Math.max(80, activeLayout.canvasWidth - 120)),
      height: Math.min(300, Math.max(80, activeLayout.canvasHeight - 120)),
    };

    const nextSlots = [...currentSlots, newSlot];
    const next = layouts.map((l) =>
      l.id === activeLayout.id
        ? { ...l, slots: nextSlots, requiredShots: nextSlots.length }
        : l
    );
    setSelectedFrameItem({ kind: "slot", index: nextSlots.length - 1 });
    saveLayouts(next, "Slot foto ditambahkan");
  };

  const removeSlot = (slotIndex) => {
    if (!activeLayout) return;
    const nextSlots = activeLayout.slots.filter((_, i) => i !== slotIndex);
    const next = layouts.map((l) =>
      l.id === activeLayout.id
        ? { ...l, slots: nextSlots, requiredShots: nextSlots.length }
        : l
    );
    setSelectedFrameItem((prev) => {
      if (!prev || prev.kind !== "slot") return prev;
      if (nextSlots.length === 0) return null;
      if (prev.index > slotIndex) return { kind: "slot", index: prev.index - 1 };
      return { kind: "slot", index: Math.min(prev.index, nextSlots.length - 1) };
    });
    saveLayouts(next, "Slot foto dihapus");
  };

  const updateSlot = (slotIndex, field, value) => {
    if (!activeLayout) return;
    const num = field === "label" ? value : Number(value) || 0;
    const nextSlots = activeLayout.slots.map((s, i) =>
      i === slotIndex ? { ...s, [field]: num } : s
    );
    const next = layouts.map((l) =>
      l.id === activeLayout.id ? { ...l, slots: nextSlots } : l
    );
    layoutsRef.current = next;
    setLayouts(next);
  };

  const moveSlotLayer = (fromIndex, toIndex) => {
    if (!activeLayout) return;
    const slots = [...activeLayout.slots];
    if (toIndex < 0 || toIndex >= slots.length) return;
    const [moved] = slots.splice(fromIndex, 1);
    slots.splice(toIndex, 0, moved);

    const next = layouts.map((l) =>
      l.id === activeLayout.id ? { ...l, slots } : l
    );
    setSelectedFrameItem((prev) => {
      if (!prev || prev.kind !== "slot") return prev;
      if (prev.index === fromIndex) return { kind: "slot", index: toIndex };
      if (fromIndex < prev.index && toIndex >= prev.index) {
        return { kind: "slot", index: prev.index - 1 };
      }
      if (fromIndex > prev.index && toIndex <= prev.index) {
        return { kind: "slot", index: prev.index + 1 };
      }
      return prev;
    });
    saveLayouts(next, "Urutan layer diperbarui");
  };

  // --- Handlers Elemen Tambahan Layout (QR Code Nextcloud & Teks Kustom) ---
  const addQrElement = () => {
    if (!activeLayout) return;
    const currentElements = Array.isArray(activeLayout.elements)
      ? activeLayout.elements
      : [];
    const newEl = createDefaultQrElement(activeLayout);
    const nextElements = [...currentElements, newEl];
    const next = layoutsRef.current.map((l) =>
      l.id === activeLayout.id ? { ...l, elements: nextElements } : l
    );
    setSelectedFrameItem({ kind: "element", index: nextElements.length - 1 });
    saveLayouts(next, "QR Nextcloud ditambahkan");
  };

  const addTextElement = () => {
    if (!activeLayout) return;
    const currentElements = Array.isArray(activeLayout.elements)
      ? activeLayout.elements
      : [];
    const textCount = currentElements.filter((e) => e.type === "text").length;
    const newEl = createDefaultTextElement(activeLayout, textCount);
    const nextElements = [...currentElements, newEl];
    const next = layoutsRef.current.map((l) =>
      l.id === activeLayout.id ? { ...l, elements: nextElements } : l
    );
    setSelectedFrameItem({ kind: "element", index: nextElements.length - 1 });
    saveLayouts(next, "Teks kustom ditambahkan");
  };

  const updateElement = (elIndex, field, value, commitNow = false) => {
    if (!activeLayout) return;
    const numericFields = new Set([
      "x",
      "y",
      "width",
      "height",
      "fontSize",
      "padding",
      "borderRadius",
      "letterSpacing",
      "lineHeight",
    ]);
    const parsedValue = numericFields.has(field) ? Number(value) || 0 : value;
    const nextElements = (activeLayout.elements || []).map((el, i) => {
      if (i !== elIndex) return el;
      if (
        el.type === "qrcode" &&
        (field === "width" || field === "height")
      ) {
        return { ...el, width: parsedValue, height: parsedValue };
      }
      return { ...el, [field]: parsedValue };
    });
    const next = layoutsRef.current.map((l) =>
      l.id === activeLayout.id ? { ...l, elements: nextElements } : l
    );
    layoutsRef.current = next;
    setLayouts(next);
    if (commitNow) {
      saveLayouts(next);
    }
  };

  const removeElement = (elIndex) => {
    if (!activeLayout) return;
    const nextElements = (activeLayout.elements || []).filter(
      (_, i) => i !== elIndex
    );
    const next = layoutsRef.current.map((l) =>
      l.id === activeLayout.id ? { ...l, elements: nextElements } : l
    );
    setSelectedFrameItem((prev) => {
      if (!prev || prev.kind !== "element") return prev;
      if (nextElements.length === 0) {
        return (activeLayout.slots?.length || 0) > 0
          ? { kind: "slot", index: 0 }
          : null;
      }
      if (prev.index > elIndex) {
        return { kind: "element", index: prev.index - 1 };
      }
      return {
        kind: "element",
        index: Math.min(prev.index, nextElements.length - 1),
      };
    });
    saveLayouts(next, "Elemen dihapus");
  };

  const moveElementLayer = (fromIndex, toIndex) => {
    if (!activeLayout) return;
    const elements = [...(activeLayout.elements || [])];
    if (toIndex < 0 || toIndex >= elements.length) return;
    const [moved] = elements.splice(fromIndex, 1);
    elements.splice(toIndex, 0, moved);
    const next = layoutsRef.current.map((l) =>
      l.id === activeLayout.id ? { ...l, elements } : l
    );
    setSelectedFrameItem((prev) => {
      if (!prev || prev.kind !== "element") return prev;
      if (prev.index === fromIndex) return { kind: "element", index: toIndex };
      if (fromIndex < prev.index && toIndex >= prev.index) {
        return { kind: "element", index: prev.index - 1 };
      }
      if (fromIndex > prev.index && toIndex <= prev.index) {
        return { kind: "element", index: prev.index + 1 };
      }
      return prev;
    });
    saveLayouts(next, "Urutan elemen diperbarui");
  };

  // --- Preset JSON Export & Import ---
  const handleExportPreset = (scope = "all") => {
    const payload = buildPresetPayload({
      scope,
      layouts: scope === "all" || scope === "layouts" ? layouts : undefined,
      backgrounds:
        scope === "all" || scope === "backgrounds" ? backgrounds : undefined,
      stickers: scope === "all" || scope === "stickers" ? stickers : undefined,
    });
    const filename = downloadPresetJson(payload, scope);
    log.info("Exported JSON preset", {
      scope,
      filename,
      layouts: payload.layouts?.length || 0,
      backgrounds: payload.backgrounds?.length || 0,
      stickers: payload.stickers?.length || 0,
    });
    const labelMap = {
      all: "Preset lengkap",
      layouts: "Preset layout",
      backgrounds: "Preset background",
      stickers: "Preset stiker",
    };
    flashSaved(`${labelMap[scope] || "Preset"} diekspor`, "ok");
  };

  const handleImportPresetFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const reader = new FileReader();
    reader.onerror = () => {
      flashSaved("Gagal membaca file JSON preset", "error");
    };
    reader.onload = () => {
      try {
        const text = typeof reader.result === "string" ? reader.result : "";
        const parsed = parsePresetJsonText(text);
        const analysis = analyzePresetConflicts(
          { layouts, backgrounds, stickers },
          parsed
        );

        log.info("Parsed JSON preset for import", {
          fileName: file.name,
          layouts: analysis.layouts.total,
          layoutsConflicts: analysis.layouts.conflicts.length,
          backgrounds: analysis.backgrounds.total,
          backgroundsConflicts: analysis.backgrounds.conflicts.length,
          stickers: analysis.stickers.total,
          stickersConflicts: analysis.stickers.conflicts.length,
        });

        setImportModal({
          fileName: file.name,
          parsed,
          analysis,
          selected: {
            layouts: analysis.layouts.present,
            backgrounds: analysis.backgrounds.present,
            stickers: analysis.stickers.present,
          },
          modes: {
            layouts: "overwrite",
            backgrounds: "overwrite",
            stickers: "overwrite",
          },
          applying: false,
          error: null,
        });
      } catch (err) {
        log.warn("Invalid JSON preset file", {
          fileName: file.name,
          error: err?.message,
        });
        flashSaved(err?.message || "File JSON preset tidak valid", "error");
      }
    };
    reader.readAsText(file);
  };

  const setImportCategoryMode = (catKey, mode) => {
    setImportModal((prev) =>
      prev ? { ...prev, modes: { ...prev.modes, [catKey]: mode } } : prev
    );
  };

  const setAllImportConflictModes = (mode) => {
    setImportModal((prev) =>
      prev
        ? {
            ...prev,
            modes: {
              layouts: mode,
              backgrounds: mode,
              stickers: mode,
            },
          }
        : prev
    );
  };

  const toggleImportCategory = (catKey) => {
    setImportModal((prev) =>
      prev
        ? {
            ...prev,
            selected: { ...prev.selected, [catKey]: !prev.selected[catKey] },
          }
        : prev
    );
  };

  const handleApplyPresetImport = async () => {
    if (!importModal || importModal.applying) return;

    const { parsed, selected, modes } = importModal;
    const tasks = [];
    const summaryParts = [];

    let nextLayouts = null;
    let nextBackgrounds = null;
    let nextStickers = null;

    if (selected.layouts && parsed.layouts?.length) {
      const merged = mergeCategoryItems(layouts, parsed.layouts, modes.layouts);
      nextLayouts = merged.items;
      tasks.push({
        key: "layouts",
        url: "/api/admin/layouts",
        data: nextLayouts,
      });
      summaryParts.push(`${parsed.layouts.length} layout`);
    }

    if (selected.backgrounds && parsed.backgrounds?.length) {
      const merged = mergeCategoryItems(
        backgrounds,
        parsed.backgrounds,
        modes.backgrounds
      );
      nextBackgrounds = merged.items;
      tasks.push({
        key: "backgrounds",
        url: "/api/admin/backgrounds",
        data: nextBackgrounds,
      });
      summaryParts.push(`${parsed.backgrounds.length} background`);
    }

    if (selected.stickers && parsed.stickers?.length) {
      const merged = mergeCategoryItems(
        stickers,
        parsed.stickers,
        modes.stickers
      );
      nextStickers = merged.items;
      tasks.push({
        key: "stickers",
        url: "/api/admin/stickers",
        data: nextStickers,
      });
      summaryParts.push(`${parsed.stickers.length} stiker`);
    }

    if (!tasks.length) {
      setImportModal((prev) =>
        prev
          ? { ...prev, error: "Pilih minimal satu kategori untuk diimpor." }
          : prev
      );
      return;
    }

    setImportModal((prev) =>
      prev ? { ...prev, applying: true, error: null } : prev
    );

    try {
      await Promise.all(
        tasks.map(async (t) => {
          const res = await fetch(t.url, {
            method: "PUT",
            headers: authHeaders,
            body: JSON.stringify(t.data),
          });
          if (!res.ok) {
            throw new Error(`Gagal menyimpan ${t.key} (HTTP ${res.status})`);
          }
        })
      );

      if (nextLayouts) {
        setLayouts(nextLayouts);
        if (
          nextLayouts.length > 0 &&
          !nextLayouts.some((l) => l.id === selectedLayoutId)
        ) {
          setSelectedLayoutId(nextLayouts[0].id);
        }
      }
      if (nextBackgrounds) setBackgrounds(nextBackgrounds);
      if (nextStickers) setStickers(nextStickers);

      log.info("Applied JSON preset import", {
        fileName: importModal.fileName,
        summary: summaryParts.join(", "),
        modes,
      });

      setImportModal(null);
      flashSaved(`Impor selesai: ${summaryParts.join(", ")}`, "ok");
    } catch (err) {
      log.warn("Failed applying JSON preset import", { error: err?.message });
      setImportModal((prev) =>
        prev
          ? {
              ...prev,
              applying: false,
              error: err?.message || "Gagal menyimpan hasil impor ke server.",
            }
          : prev
      );
    }
  };

  const activeMeta = SECTION_META[activeTab] || SECTION_META.layouts;

  const storageNavMeta = statusLoading
    ? "…"
    : status?.nextcloud?.configured
    ? status.nextcloud.connected
      ? "Online"
      : "Cek"
    : "Lokal";

  const storageNavClass =
    status?.nextcloud?.configured && status.nextcloud.connected
      ? "is-ok"
      : status?.nextcloud?.configured && !status.nextcloud.connected
      ? "is-warn"
      : "";

  return (
    <div className="admin-shell">
      {/* Input tersembunyi untuk Impor Preset JSON */}
      <input
        ref={presetImportInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: "none" }}
        onChange={handleImportPresetFile}
      />

      {/* Sidebar Navigasi */}
      <aside className="admin-sidebar" aria-label="Navigasi Admin">
        <div className="admin-brand">
          <div className="admin-brand-left">
            <span className="admin-brand-mark">
              <IconSliders size={16} />
            </span>
            <div>
              <div className="admin-brand-title">
                {settings.boothName?.trim() || "Photobox"}
              </div>
              <div className="admin-brand-sub">Konsol Admin</div>
            </div>
          </div>
          <div className="admin-mobile-preset-bar">
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => handleExportPreset("all")}
              title="Ekspor semua preset ke JSON"
            >
              <IconDownload size={14} />
              <span>Ekspor</span>
            </button>
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => presetImportInputRef.current?.click()}
              title="Impor preset JSON"
            >
              <IconUpload size={14} />
              <span>Impor</span>
            </button>
          </div>
        </div>

        <nav className="admin-nav">
          <button
            type="button"
            className={`admin-nav-btn ${activeTab === "layouts" ? "is-active" : ""}`}
            onClick={() => setActiveTab("layouts")}
          >
            <span className="admin-nav-label">
              <span className="admin-nav-icon">
                <IconLayout size={17} />
              </span>
              <span>Frame & Layout</span>
            </span>
            <span className="admin-nav-meta">{layouts.length}</span>
          </button>

          <button
            type="button"
            className={`admin-nav-btn ${activeTab === "storage" ? "is-active" : ""}`}
            onClick={() => setActiveTab("storage")}
          >
            <span className="admin-nav-label">
              <span className="admin-nav-icon">
                <IconServer size={17} />
              </span>
              <span>Penyimpanan</span>
            </span>
            <span className={`admin-nav-meta ${storageNavClass}`}>
              {storageNavMeta}
            </span>
          </button>

          <button
            type="button"
            className={`admin-nav-btn ${activeTab === "backgrounds" ? "is-active" : ""}`}
            onClick={() => setActiveTab("backgrounds")}
          >
            <span className="admin-nav-label">
              <span className="admin-nav-icon">
                <IconPalette size={17} />
              </span>
              <span>Background</span>
            </span>
            <span className="admin-nav-meta">{backgrounds.length}</span>
          </button>

          <button
            type="button"
            className={`admin-nav-btn ${activeTab === "stickers" ? "is-active" : ""}`}
            onClick={() => setActiveTab("stickers")}
          >
            <span className="admin-nav-label">
              <span className="admin-nav-icon">
                <IconSparkles size={17} />
              </span>
              <span>Stiker</span>
            </span>
            <span className="admin-nav-meta">{stickers.length}</span>
          </button>

          <button
            type="button"
            className={`admin-nav-btn ${activeTab === "stats" ? "is-active" : ""}`}
            onClick={() => setActiveTab("stats")}
          >
            <span className="admin-nav-label">
              <span className="admin-nav-icon">
                <IconBarChart size={17} />
              </span>
              <span>Statistik</span>
            </span>
            <span className="admin-nav-meta tabular-nums">
              {frameStats
                ? Number(frameStats.totals?.allTime || 0).toLocaleString("id-ID")
                : "0"}
            </span>
          </button>

          <button
            type="button"
            className={`admin-nav-btn ${activeTab === "settings" ? "is-active" : ""}`}
            onClick={() => setActiveTab("settings")}
          >
            <span className="admin-nav-label">
              <span className="admin-nav-icon">
                <IconSettings size={17} />
              </span>
              <span>Settings</span>
            </span>
            <span className="admin-nav-meta">
              {settings.mode === "kiosk" ? "Kiosk" : "Normal"}
            </span>
          </button>
        </nav>

        <div className="admin-sidebar-footer">
          <div className="admin-sidebar-mode">
            <p className="admin-footer-title">Mode Operasi</p>
            <div
              className="admin-mode-segmented"
              role="group"
              aria-label="Mode tampilan photobox"
            >
              <button
                type="button"
                className={`admin-mode-btn ${
                  settings.mode !== "kiosk" ? "is-active" : ""
                }`}
                aria-pressed={settings.mode !== "kiosk"}
                disabled={savingSettings}
                onClick={() => handleToggleMode("normal")}
              >
                Normal
              </button>
              <button
                type="button"
                className={`admin-mode-btn ${
                  settings.mode === "kiosk" ? "is-active" : ""
                }`}
                aria-pressed={settings.mode === "kiosk"}
                disabled={savingSettings}
                onClick={() => handleToggleMode("kiosk")}
              >
                Kiosk
              </button>
            </div>
          </div>

          <p className="admin-footer-title">Preset JSON lengkap</p>
          <div className="admin-footer-actions">
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => handleExportPreset("all")}
              title="Ekspor semua layout, background, dan stiker ke JSON"
            >
              <IconDownload size={14} />
              <span>Ekspor</span>
            </button>
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={() => presetImportInputRef.current?.click()}
              title="Impor preset JSON (layout, background, dan stiker)"
            >
              <IconUpload size={14} />
              <span>Impor</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Kolom Utama */}
      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-breadcrumb">
            <span>Admin</span>
            <span className="admin-breadcrumb-sep">/</span>
            <span className="admin-breadcrumb-current">
              {activeMeta.breadcrumb}
            </span>
          </div>

          <div className="admin-topbar-right">
            {toast && (
              <div
                role="status"
                className={`admin-toast ${
                  toast.tone === "warn"
                    ? "is-warn"
                    : toast.tone === "error"
                    ? "is-error"
                    : ""
                }`}
              >
                {toast.tone === "ok" ? (
                  <IconCheck size={14} />
                ) : (
                  <IconAlert size={14} />
                )}
                <span>{toast.text}</span>
              </div>
            )}
            <button
              type="button"
              className="admin-btn-secondary admin-btn-sm"
              onClick={onClose}
            >
              <IconClose size={14} />
              <span>Tutup Admin</span>
            </button>
          </div>
        </header>

        <div className="admin-scroll">
          <div className="admin-container">
            {loadingData ? (
              <>
                <div className="admin-page-head">
                  <div>
                    <h1 className="admin-page-title">{activeMeta.title}</h1>
                    <p className="admin-page-sub">Memuat konfigurasi booth…</p>
                  </div>
                </div>
                <div className="admin-skeleton-grid">
                  <div className="admin-skeleton-box" />
                  <div className="admin-skeleton-box" />
                  <div className="admin-skeleton-box" />
                </div>
              </>
            ) : (
              <>
                {/* ==================================================== */}
                {/* TAB 1: FRAME & LAYOUT                                */}
                {/* ==================================================== */}
                {activeTab === "layouts" && (
                  <>
                    <div className="admin-page-head">
                      <div>
                        <h1 className="admin-page-title">{activeMeta.title}</h1>
                        <p className="admin-page-sub">{activeMeta.subtitle}</p>
                      </div>
                      <div className="admin-actions-row">
                        {layoutsSubTab === "groups" ? (
                          <button
                            type="button"
                            className="admin-btn-primary"
                            onClick={() => openCreateGroupModal(false)}
                          >
                            <IconPlus size={16} />
                            <span>Buat Grup Baru</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="admin-btn-primary"
                            onClick={addLayout}
                          >
                            <IconPlus size={16} />
                            <span>Buat Frame Baru</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={() => handleExportPreset("layouts")}
                          title="Ekspor hanya daftar layout ke file JSON"
                        >
                          <IconDownload size={15} />
                          <span>Ekspor</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={() => presetImportInputRef.current?.click()}
                          title="Impor preset JSON"
                        >
                          <IconUpload size={15} />
                          <span>Impor JSON</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-ghost"
                          onClick={() => requestResetDefaults("layouts")}
                          title="Pulihkan seluruh frame dan grup bawaan"
                        >
                          <IconRotateCcw size={15} />
                          <span>Pulihkan</span>
                        </button>
                      </div>
                    </div>

                    {/* Sub-tab Daftar Frame / Grup Frame */}
                    <div
                      className="admin-subtabs"
                      role="tablist"
                      aria-label="Submenu Frame dan Grup"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={layoutsSubTab === "frames"}
                        className={`admin-subtab-btn ${
                          layoutsSubTab === "frames" ? "is-active" : ""
                        }`}
                        onClick={() => setLayoutsSubTab("frames")}
                      >
                        <span>Daftar Frame</span>
                        <span className="admin-subtab-count tabular-nums">
                          {layouts.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={layoutsSubTab === "groups"}
                        className={`admin-subtab-btn ${
                          layoutsSubTab === "groups" ? "is-active" : ""
                        }`}
                        onClick={() => setLayoutsSubTab("groups")}
                      >
                        <span>Grup Frame</span>
                        <span className="admin-subtab-count tabular-nums">
                          {frameGroups.length}
                        </span>
                      </button>
                    </div>

                    {layoutsSubTab === "frames" && (
                      <>
                        {/* Pemilih Frame */}
                        <div className="admin-frame-strip" role="tablist">
                          {layouts.map((l) => {
                            const frameUsageCount =
                              frameStats?.frames?.find((f) => f.id === l.id)
                                ?.allTime || 0;
                            const groupObj = frameGroups.find(
                              (g) => g.id === l.groupId
                            );
                            return (
                              <button
                                key={l.id}
                                type="button"
                                role="tab"
                                aria-selected={l.id === activeLayout?.id}
                                className={`admin-frame-tab ${
                                  l.id === activeLayout?.id ? "is-active" : ""
                                }`}
                                onClick={() => {
                                  setSelectedLayoutId(l.id);
                                  setSelectedFrameItem({
                                    kind: "slot",
                                    index: 0,
                                  });
                                }}
                              >
                                <span>{l.name}</span>
                                <span className="admin-frame-tab-count">
                                  {l.slots?.length || 0} slot
                                  {groupObj ? ` · ${groupObj.name}` : ""}
                                  {frameUsageCount > 0 && (
                                    <span className="admin-frame-tab-uses tabular-nums">
                                      · {frameUsageCount.toLocaleString("id-ID")}×
                                    </span>
                                  )}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                    {activeLayout && (
                      <div className="admin-layout-grid">
                        {/* Kolom Kiri: Interactive Visual Editor + Overlay Frame */}
                        <div className="admin-preview-sticky">
                          <div className="admin-panel">
                            <div className="admin-panel-head">
                              <div>
                                <h2 className="admin-panel-title">
                                  Editor Visual Frame
                                </h2>
                                <p className="admin-panel-desc">
                                  Geser atau tarik handle slot foto, QR
                                  Nextcloud, atau teks langsung di kanvas.
                                  Otomatis menempel ke garis tengah (tahan Alt
                                  untuk bebas).
                                </p>
                              </div>
                            </div>

                            <InteractiveFrameEditor
                              layout={activeLayout}
                              boothName={settings.boothName}
                              selectedItem={selectedFrameItem}
                              onSelectItem={setSelectedFrameItem}
                              onChangeSlot={handleChangeSlotLive}
                              onChangeElement={handleChangeElementLive}
                              onCommit={handleCommitSlots}
                            />

                            <hr className="admin-divider" />

                            <div className="admin-field">
                              <span className="admin-label">
                                Template Gambar Frame (PNG/JPG)
                              </span>
                              <p
                                className="admin-panel-desc"
                                style={{ marginBottom: 6 }}
                              >
                                Gambar overlay transparan diletakkan di lapisan
                                paling atas foto.
                              </p>

                              {activeLayout.frameOverlayUrl ? (
                                <>
                                  <div className="admin-overlay-row">
                                    <img
                                      src={activeLayout.frameOverlayUrl}
                                      alt="Overlay Frame"
                                      className="admin-overlay-thumb"
                                    />
                                    <div
                                      style={{
                                        display: "flex",
                                        gap: 8,
                                        flexWrap: "wrap",
                                        flex: 1,
                                      }}
                                    >
                                      <label className="admin-btn-secondary admin-btn-sm">
                                        <IconImagePlus size={14} />
                                        <span>Ganti</span>
                                        <input
                                          type="file"
                                          accept="image/png,image/jpeg"
                                          style={{ display: "none" }}
                                          onChange={handleUploadFrameOverlay}
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        className="admin-btn-danger admin-btn-sm"
                                        onClick={handleRemoveFrameOverlay}
                                      >
                                        <IconTrash size={14} />
                                        <span>Hapus</span>
                                      </button>
                                    </div>
                                  </div>

                                  <label
                                    className={`admin-checkbox-card ${
                                      activeLayout.useBackground !== false
                                        ? "is-checked"
                                        : ""
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      className="admin-checkbox-input"
                                      checked={
                                        activeLayout.useBackground !== false
                                      }
                                      onChange={(e) =>
                                        handleToggleUseBackground(
                                          e.target.checked
                                        )
                                      }
                                    />
                                    <div>
                                      <span className="admin-checkbox-title">
                                        Pakai Background
                                      </span>
                                      <span className="admin-checkbox-desc">
                                        {activeLayout.useBackground !== false
                                          ? "Tamu tetap memilih warna atau gambar background seperti biasa."
                                          : "Frame dipakai apa adanya. Opsi pilih background disembunyikan dan dilewati otomatis."}
                                      </span>
                                    </div>
                                  </label>
                                </>
                              ) : (
                                <label
                                  className="admin-btn-secondary"
                                  style={{ width: "100%" }}
                                >
                                  <IconUpload size={15} />
                                  <span>Unggah Overlay PNG / JPG</span>
                                  <input
                                    type="file"
                                    accept="image/png,image/jpeg"
                                    style={{ display: "none" }}
                                    onChange={handleUploadFrameOverlay}
                                  />
                                </label>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Kolom Kanan: Pengaturan Kanvas & Daftar Slot */}
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 20,
                          }}
                        >
                          <div className="admin-panel">
                            <div className="admin-panel-head">
                              <h2 className="admin-panel-title">
                                Pengaturan Kanvas
                              </h2>
                              <button
                                type="button"
                                className="admin-btn-danger admin-btn-sm"
                                onClick={deleteActiveLayout}
                              >
                                <IconTrash size={14} />
                                <span>Hapus Frame</span>
                              </button>
                            </div>

                            <div className="admin-field">
                              <label
                                htmlFor="admin-frame-name"
                                className="admin-label"
                              >
                                Nama Frame
                              </label>
                              <input
                                id="admin-frame-name"
                                className="admin-input"
                                value={activeLayout.name}
                                onChange={(e) =>
                                  updateActiveLayoutField("name", e.target.value)
                                }
                                onBlur={commitActiveLayout}
                              />
                            </div>

                            <div className="admin-field">
                              <label
                                htmlFor="admin-frame-group"
                                className="admin-label"
                              >
                                Grup Frame
                              </label>
                              <div className="admin-group-select-row">
                                <select
                                  id="admin-frame-group"
                                  className="admin-input"
                                  value={activeLayout.groupId || ""}
                                  onChange={(e) =>
                                    handleChangeActiveLayoutGroup(e.target.value)
                                  }
                                >
                                  <option value="">— Tanpa grup —</option>
                                  {frameGroups.map((g) => (
                                    <option key={g.id} value={g.id}>
                                      {g.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="admin-btn-secondary admin-btn-sm"
                                  onClick={() => openCreateGroupModal(true)}
                                  title="Buat grup baru dan langsung pilih untuk frame ini"
                                >
                                  <IconPlus size={14} />
                                  <span>Grup</span>
                                </button>
                              </div>
                            </div>

                            <div className="admin-field">
                              <span className="admin-label">Preset Kertas</span>
                              <div className="admin-preset-grid">
                                {PAPER_PRESETS.map((p) => (
                                  <button
                                    key={p.key}
                                    type="button"
                                    className="admin-preset-btn"
                                    onClick={() => applyPaperPreset(p.key)}
                                  >
                                    {p.label}{" "}
                                    <span
                                      className="tabular-nums"
                                      style={{ color: "#7D86A0", marginLeft: 4 }}
                                    >
                                      {p.dims}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="admin-dims-grid">
                              <div className="admin-field">
                                <label
                                  htmlFor="admin-paper-hint"
                                  className="admin-label"
                                >
                                  Label Kertas
                                </label>
                                <input
                                  id="admin-paper-hint"
                                  className="admin-input"
                                  value={activeLayout.paperHint || ""}
                                  onChange={(e) =>
                                    updateActiveLayoutField(
                                      "paperHint",
                                      e.target.value
                                    )
                                  }
                                  onBlur={commitActiveLayout}
                                />
                              </div>
                              <div className="admin-field">
                                <label
                                  htmlFor="admin-canvas-w"
                                  className="admin-label"
                                >
                                  Lebar (px)
                                </label>
                                <input
                                  id="admin-canvas-w"
                                  type="number"
                                  className="admin-input admin-input-num"
                                  value={activeLayout.canvasWidth}
                                  onChange={(e) =>
                                    updateActiveLayoutField(
                                      "canvasWidth",
                                      Number(e.target.value)
                                    )
                                  }
                                  onBlur={commitActiveLayout}
                                />
                              </div>
                              <div className="admin-field">
                                <label
                                  htmlFor="admin-canvas-h"
                                  className="admin-label"
                                >
                                  Tinggi (px)
                                </label>
                                <input
                                  id="admin-canvas-h"
                                  type="number"
                                  className="admin-input admin-input-num"
                                  value={activeLayout.canvasHeight}
                                  onChange={(e) =>
                                    updateActiveLayoutField(
                                      "canvasHeight",
                                      Number(e.target.value)
                                    )
                                  }
                                  onBlur={commitActiveLayout}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="admin-panel">
                            <div className="admin-panel-head">
                              <div>
                                <h2 className="admin-panel-title">
                                  Urutan Layer Foto (
                                  <span className="tabular-nums">
                                    {activeLayout.slots?.length || 0}
                                  </span>
                                  )
                                </h2>
                                <p className="admin-panel-desc">
                                  Klik layer untuk memilih dan mengedit posisinya
                                  langsung di kanvas pratinjau.
                                </p>
                              </div>
                              <button
                                type="button"
                                className="admin-btn-secondary admin-btn-sm"
                                onClick={addSlot}
                              >
                                <IconPlus size={14} />
                                <span>Tambah Slot</span>
                              </button>
                            </div>

                            <div className="admin-slot-list">
                              {(activeLayout.slots || []).map((slot, i) => {
                                const isSelected =
                                  selectedFrameItem?.kind === "slot" &&
                                  selectedFrameItem.index === i;
                                return (
                                  <div
                                    key={i}
                                    className={`admin-layer-item ${
                                      isSelected ? "is-selected" : ""
                                    }`}
                                    onClick={() =>
                                      setSelectedFrameItem({
                                        kind: "slot",
                                        index: i,
                                      })
                                    }
                                  >
                                    <div className="admin-layer-head">
                                      <LayerMiniPreview
                                        layout={activeLayout}
                                        slot={slot}
                                        variant="slot"
                                        isSelected={isSelected}
                                      />
                                      <div className="admin-layer-info">
                                        <div className="admin-layer-name-row">
                                          <span className="admin-slot-idx">
                                            #{i + 1}
                                          </span>
                                          <input
                                            className="admin-input"
                                            style={{ minHeight: 34 }}
                                            value={
                                              slot.label || `Foto ${i + 1}`
                                            }
                                            placeholder={`Nama layer (mis. Foto ${
                                              i + 1
                                            })`}
                                            onFocus={() =>
                                              setSelectedFrameItem({
                                                kind: "slot",
                                                index: i,
                                              })
                                            }
                                            onClick={(e) =>
                                              e.stopPropagation()
                                            }
                                            onChange={(e) =>
                                              updateSlot(
                                                i,
                                                "label",
                                                e.target.value
                                              )
                                            }
                                            onBlur={commitActiveLayout}
                                          />
                                        </div>
                                        <span className="admin-layer-dims">
                                          X {Math.round(slot.x)} · Y{" "}
                                          {Math.round(slot.y)} ·{" "}
                                          {Math.round(slot.width)}×
                                          {Math.round(slot.height)} px
                                        </span>
                                      </div>

                                      <div
                                        style={{
                                          display: "flex",
                                          gap: 4,
                                          flexShrink: 0,
                                        }}
                                      >
                                        <button
                                          type="button"
                                          className="admin-btn-icon"
                                          disabled={i === 0}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            moveSlotLayer(i, i - 1);
                                          }}
                                          title="Pindah urutan naik"
                                          aria-label="Pindah urutan naik"
                                        >
                                          <IconChevronUp size={15} />
                                        </button>
                                        <button
                                          type="button"
                                          className="admin-btn-icon"
                                          disabled={
                                            i ===
                                            activeLayout.slots.length - 1
                                          }
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            moveSlotLayer(i, i + 1);
                                          }}
                                          title="Pindah urutan turun"
                                          aria-label="Pindah urutan turun"
                                        >
                                          <IconChevronDown size={15} />
                                        </button>
                                        <button
                                          type="button"
                                          className="admin-btn-icon is-danger"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            removeSlot(i);
                                          }}
                                          title="Hapus layer ini"
                                          aria-label="Hapus layer"
                                        >
                                          <IconTrash size={14} />
                                        </button>
                                      </div>
                                    </div>

                                    {isSelected && (
                                      <div
                                        className="admin-slot-coords"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <label className="admin-coord-cell">
                                          <span className="admin-coord-key">
                                            X
                                          </span>
                                          <input
                                            type="number"
                                            className="admin-coord-input"
                                            value={slot.x}
                                            onChange={(e) =>
                                              updateSlot(i, "x", e.target.value)
                                            }
                                            onBlur={commitActiveLayout}
                                          />
                                        </label>
                                        <label className="admin-coord-cell">
                                          <span className="admin-coord-key">
                                            Y
                                          </span>
                                          <input
                                            type="number"
                                            className="admin-coord-input"
                                            value={slot.y}
                                            onChange={(e) =>
                                              updateSlot(i, "y", e.target.value)
                                            }
                                            onBlur={commitActiveLayout}
                                          />
                                        </label>
                                        <label className="admin-coord-cell">
                                          <span className="admin-coord-key">
                                            W
                                          </span>
                                          <input
                                            type="number"
                                            className="admin-coord-input"
                                            value={slot.width}
                                            onChange={(e) =>
                                              updateSlot(
                                                i,
                                                "width",
                                                e.target.value
                                              )
                                            }
                                            onBlur={commitActiveLayout}
                                          />
                                        </label>
                                        <label className="admin-coord-cell">
                                          <span className="admin-coord-key">
                                            H
                                          </span>
                                          <input
                                            type="number"
                                            className="admin-coord-input"
                                            value={slot.height}
                                            onChange={(e) =>
                                              updateSlot(
                                                i,
                                                "height",
                                                e.target.value
                                              )
                                            }
                                            onBlur={commitActiveLayout}
                                          />
                                        </label>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                          <div className="admin-panel">
                            <div className="admin-panel-head">
                              <div>
                                <h2 className="admin-panel-title">
                                  Elemen Tambahan (
                                  <span className="tabular-nums">
                                    {activeLayout.elements?.length || 0}
                                  </span>
                                  )
                                </h2>
                                <p className="admin-panel-desc">
                                  Tambahkan QR Code halaman akhir Nextcloud atau
                                  teks reguler dengan font dan gaya kustom di
                                  atas frame.
                                </p>
                              </div>
                              <div className="admin-actions-row">
                                <button
                                  type="button"
                                  className="admin-btn-secondary admin-btn-sm"
                                  onClick={addQrElement}
                                >
                                  <IconPlus size={14} />
                                  <span>QR Nextcloud</span>
                                </button>
                                <button
                                  type="button"
                                  className="admin-btn-secondary admin-btn-sm"
                                  onClick={addTextElement}
                                >
                                  <IconPlus size={14} />
                                  <span>Teks</span>
                                </button>
                              </div>
                            </div>

                            {(!activeLayout.elements ||
                              activeLayout.elements.length === 0) ? (
                              <div className="admin-el-empty">
                                Belum ada elemen tambahan. Klik{" "}
                                <strong>+ QR Nextcloud</strong> untuk menaruh QR
                                link galeri akhir pada hasil foto, atau{" "}
                                <strong>+ Teks</strong> untuk judul/tanggal
                                acara.
                              </div>
                            ) : (
                              <div className="admin-slot-list">
                                {activeLayout.elements.map((el, i) => {
                                  const isSelected =
                                    selectedFrameItem?.kind === "element" &&
                                    selectedFrameItem.index === i;
                                  const isQr = el.type === "qrcode";

                                  return (
                                    <div
                                      key={el.id || i}
                                      className={`admin-layer-item ${
                                        isSelected ? "is-selected" : ""
                                      }`}
                                      onClick={() =>
                                        setSelectedFrameItem({
                                          kind: "element",
                                          index: i,
                                        })
                                      }
                                    >
                                      <div className="admin-layer-head">
                                        <LayerMiniPreview
                                          layout={activeLayout}
                                          slot={el}
                                          variant={isQr ? "qrcode" : "text"}
                                          isSelected={isSelected}
                                        />
                                        <div className="admin-layer-info">
                                          <div className="admin-layer-name-row">
                                            <span
                                              className={`admin-el-kind-tag ${
                                                isQr ? "is-qr" : "is-text"
                                              }`}
                                            >
                                              {isQr ? "QR" : "Teks"}
                                            </span>
                                            <input
                                              className="admin-input"
                                              style={{ minHeight: 34 }}
                                              value={
                                                el.label ||
                                                (isQr
                                                  ? "QR Nextcloud"
                                                  : `Teks ${i + 1}`)
                                              }
                                              placeholder={
                                                isQr
                                                  ? "Nama QR"
                                                  : "Nama layer teks"
                                              }
                                              onFocus={() =>
                                                setSelectedFrameItem({
                                                  kind: "element",
                                                  index: i,
                                                })
                                              }
                                              onClick={(e) =>
                                                e.stopPropagation()
                                              }
                                              onChange={(e) =>
                                                updateElement(
                                                  i,
                                                  "label",
                                                  e.target.value
                                                )
                                              }
                                              onBlur={commitActiveLayout}
                                            />
                                          </div>
                                          <span className="admin-layer-dims">
                                            X {Math.round(el.x)} · Y{" "}
                                            {Math.round(el.y)} ·{" "}
                                            {Math.round(el.width)}×
                                            {Math.round(
                                              isQr ? el.width : el.height
                                            )}{" "}
                                            px{isQr ? " · 1:1" : ""}
                                          </span>
                                        </div>

                                        <div
                                          style={{
                                            display: "flex",
                                            gap: 4,
                                            flexShrink: 0,
                                          }}
                                        >
                                          <button
                                            type="button"
                                            className="admin-btn-icon"
                                            disabled={i === 0}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              moveElementLayer(i, i - 1);
                                            }}
                                            title="Pindah urutan naik"
                                            aria-label="Pindah urutan naik"
                                          >
                                            <IconChevronUp size={15} />
                                          </button>
                                          <button
                                            type="button"
                                            className="admin-btn-icon"
                                            disabled={
                                              i ===
                                              activeLayout.elements.length - 1
                                            }
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              moveElementLayer(i, i + 1);
                                            }}
                                            title="Pindah urutan turun"
                                            aria-label="Pindah urutan turun"
                                          >
                                            <IconChevronDown size={15} />
                                          </button>
                                          <button
                                            type="button"
                                            className="admin-btn-icon is-danger"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              removeElement(i);
                                            }}
                                            title="Hapus elemen ini"
                                            aria-label="Hapus elemen"
                                          >
                                            <IconTrash size={14} />
                                          </button>
                                        </div>
                                      </div>

                                      {isSelected && (
                                        <div
                                          className="admin-el-controls"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <div className="admin-slot-coords">
                                            <label className="admin-coord-cell">
                                              <span className="admin-coord-key">
                                                X
                                              </span>
                                              <input
                                                type="number"
                                                className="admin-coord-input"
                                                value={el.x}
                                                onChange={(e) =>
                                                  updateElement(
                                                    i,
                                                    "x",
                                                    e.target.value
                                                  )
                                                }
                                                onBlur={commitActiveLayout}
                                              />
                                            </label>
                                            <label className="admin-coord-cell">
                                              <span className="admin-coord-key">
                                                Y
                                              </span>
                                              <input
                                                type="number"
                                                className="admin-coord-input"
                                                value={el.y}
                                                onChange={(e) =>
                                                  updateElement(
                                                    i,
                                                    "y",
                                                    e.target.value
                                                  )
                                                }
                                                onBlur={commitActiveLayout}
                                              />
                                            </label>
                                            {isQr ? (
                                              <label className="admin-coord-cell is-span-2">
                                                <span className="admin-coord-key">
                                                  Ukuran 1:1
                                                </span>
                                                <input
                                                  type="number"
                                                  min={40}
                                                  className="admin-coord-input"
                                                  value={el.width}
                                                  onChange={(e) =>
                                                    updateElement(
                                                      i,
                                                      "width",
                                                      e.target.value
                                                    )
                                                  }
                                                  onBlur={commitActiveLayout}
                                                />
                                              </label>
                                            ) : (
                                              <>
                                                <label className="admin-coord-cell">
                                                  <span className="admin-coord-key">
                                                    W
                                                  </span>
                                                  <input
                                                    type="number"
                                                    className="admin-coord-input"
                                                    value={el.width}
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "width",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                                <label className="admin-coord-cell">
                                                  <span className="admin-coord-key">
                                                    H
                                                  </span>
                                                  <input
                                                    type="number"
                                                    className="admin-coord-input"
                                                    value={el.height}
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "height",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                              </>
                                            )}
                                          </div>

                                          {isQr ? (
                                            <div className="admin-el-style-stack">
                                              <p className="admin-el-hint">
                                                QR otomatis mengarah ke link
                                                halaman akhir Nextcloud milik
                                                masing-masing sesi tamu saat
                                                foto dibuat &amp; dicetak.
                                              </p>

                                              <div className="admin-el-style-row">
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Warna QR
                                                  </span>
                                                  <div className="admin-color-chip-row">
                                                    <input
                                                      type="color"
                                                      className="admin-color-swatch"
                                                      value={
                                                        el.fgColor || "#13151F"
                                                      }
                                                      onChange={(e) =>
                                                        updateElement(
                                                          i,
                                                          "fgColor",
                                                          e.target.value,
                                                          true
                                                        )
                                                      }
                                                    />
                                                    <span className="admin-color-hex tabular-nums">
                                                      {el.fgColor || "#13151F"}
                                                    </span>
                                                  </div>
                                                </label>

                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Warna Latar
                                                  </span>
                                                  <div className="admin-color-chip-row">
                                                    <input
                                                      type="color"
                                                      className="admin-color-swatch"
                                                      disabled={Boolean(
                                                        el.transparentBg
                                                      )}
                                                      value={
                                                        el.bgColor || "#FFFFFF"
                                                      }
                                                      onChange={(e) =>
                                                        updateElement(
                                                          i,
                                                          "bgColor",
                                                          e.target.value,
                                                          true
                                                        )
                                                      }
                                                    />
                                                    <span className="admin-color-hex tabular-nums">
                                                      {el.transparentBg
                                                        ? "Transparan"
                                                        : el.bgColor ||
                                                          "#FFFFFF"}
                                                    </span>
                                                  </div>
                                                </label>
                                              </div>

                                              <label className="admin-el-check-inline">
                                                <input
                                                  type="checkbox"
                                                  checked={Boolean(
                                                    el.transparentBg
                                                  )}
                                                  onChange={(e) =>
                                                    updateElement(
                                                      i,
                                                      "transparentBg",
                                                      e.target.checked,
                                                      true
                                                    )
                                                  }
                                                />
                                                <span>
                                                  Latar QR transparan (tanpa
                                                  kotak putih)
                                                </span>
                                              </label>

                                              <div className="admin-el-style-row">
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Padding (px)
                                                  </span>
                                                  <input
                                                    type="number"
                                                    min={0}
                                                    max={48}
                                                    className="admin-input admin-input-num"
                                                    style={{ minHeight: 34 }}
                                                    value={el.padding ?? 8}
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "padding",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Radius Sudut (px)
                                                  </span>
                                                  <input
                                                    type="number"
                                                    min={0}
                                                    max={48}
                                                    className="admin-input admin-input-num"
                                                    style={{ minHeight: 34 }}
                                                    value={
                                                      el.borderRadius ?? 10
                                                    }
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "borderRadius",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                              </div>
                                            </div>
                                          ) : (
                                            <div className="admin-el-style-stack">
                                              <div className="admin-el-field">
                                                <div className="admin-el-label-row">
                                                  <span className="admin-label">
                                                    Isi Teks
                                                  </span>
                                                  <button
                                                    type="button"
                                                    className="admin-el-var-btn"
                                                    onClick={() => {
                                                      const cur = String(
                                                        el.text ?? ""
                                                      );
                                                      const sep =
                                                        cur &&
                                                        !/[\s\n]$/.test(cur)
                                                          ? " "
                                                          : "";
                                                      updateElement(
                                                        i,
                                                        "text",
                                                        `${cur}${sep}${BOOTH_NAME_TOKEN}`,
                                                        true
                                                      );
                                                    }}
                                                    title={`Sisipkan variabel ${BOOTH_NAME_TOKEN} untuk nama photobox aktif`}
                                                  >
                                                    + Nama Photobox
                                                  </button>
                                                </div>
                                                <textarea
                                                  rows={2}
                                                  className="admin-input admin-textarea"
                                                  value={el.text ?? ""}
                                                  placeholder="Tulis teks acara, tanggal, atau gunakan {{booth_name}}..."
                                                  onChange={(e) =>
                                                    updateElement(
                                                      i,
                                                      "text",
                                                      e.target.value
                                                    )
                                                  }
                                                  onBlur={commitActiveLayout}
                                                />
                                                <p className="admin-el-var-note">
                                                  Gunakan{" "}
                                                  <code>{BOOTH_NAME_TOKEN}</code>{" "}
                                                  untuk menampilkan nama
                                                  photobox aktif (
                                                  <strong>
                                                    {settings.boothName ||
                                                      "Photobox"}
                                                  </strong>
                                                  ).
                                                </p>
                                              </div>

                                              <div className="admin-el-style-row is-font-row">
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Font
                                                  </span>
                                                  <select
                                                    className="admin-input"
                                                    style={{ minHeight: 34 }}
                                                    value={
                                                      el.fontFamily ||
                                                      "Plus Jakarta Sans"
                                                    }
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "fontFamily",
                                                        e.target.value,
                                                        true
                                                      )
                                                    }
                                                  >
                                                    {TEXT_FONT_OPTIONS.map(
                                                      (f) => (
                                                        <option
                                                          key={f.value}
                                                          value={f.value}
                                                        >
                                                          {f.label}
                                                        </option>
                                                      )
                                                    )}
                                                  </select>
                                                </label>
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Ukuran (px)
                                                  </span>
                                                  <input
                                                    type="number"
                                                    min={10}
                                                    max={240}
                                                    className="admin-input admin-input-num"
                                                    style={{ minHeight: 34 }}
                                                    value={el.fontSize ?? 32}
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "fontSize",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                              </div>

                                              <div className="admin-el-style-row">
                                                <div className="admin-el-field">
                                                  <span className="admin-label">
                                                    Gaya Huruf
                                                  </span>
                                                  <div className="admin-el-toggle-group">
                                                    {[
                                                      {
                                                        v: "400",
                                                        label: "Normal",
                                                      },
                                                      {
                                                        v: "600",
                                                        label: "Semi",
                                                      },
                                                      {
                                                        v: "700",
                                                        label: "Tebal",
                                                      },
                                                    ].map((w) => (
                                                      <button
                                                        key={w.v}
                                                        type="button"
                                                        className={`admin-el-toggle-btn ${
                                                          String(
                                                            el.fontWeight ||
                                                              "700"
                                                          ) === w.v
                                                            ? "is-active"
                                                            : ""
                                                        }`}
                                                        onClick={() =>
                                                          updateElement(
                                                            i,
                                                            "fontWeight",
                                                            w.v,
                                                            true
                                                          )
                                                        }
                                                      >
                                                        {w.label}
                                                      </button>
                                                    ))}
                                                    <button
                                                      type="button"
                                                      className={`admin-el-toggle-btn ${
                                                        el.fontStyle ===
                                                        "italic"
                                                          ? "is-active"
                                                          : ""
                                                      }`}
                                                      style={{
                                                        fontStyle: "italic",
                                                      }}
                                                      onClick={() =>
                                                        updateElement(
                                                          i,
                                                          "fontStyle",
                                                          el.fontStyle ===
                                                            "italic"
                                                            ? "normal"
                                                            : "italic",
                                                          true
                                                        )
                                                      }
                                                    >
                                                      Miring
                                                    </button>
                                                  </div>
                                                </div>

                                                <div className="admin-el-field">
                                                  <span className="admin-label">
                                                    Perataan
                                                  </span>
                                                  <div className="admin-el-toggle-group">
                                                    {[
                                                      {
                                                        v: "left",
                                                        label: "Kiri",
                                                      },
                                                      {
                                                        v: "center",
                                                        label: "Tengah",
                                                      },
                                                      {
                                                        v: "right",
                                                        label: "Kanan",
                                                      },
                                                    ].map((a) => (
                                                      <button
                                                        key={a.v}
                                                        type="button"
                                                        className={`admin-el-toggle-btn ${
                                                          (el.textAlign ||
                                                            "center") === a.v
                                                            ? "is-active"
                                                            : ""
                                                        }`}
                                                        onClick={() =>
                                                          updateElement(
                                                            i,
                                                            "textAlign",
                                                            a.v,
                                                            true
                                                          )
                                                        }
                                                      >
                                                        {a.label}
                                                      </button>
                                                    ))}
                                                  </div>
                                                </div>
                                              </div>

                                              <div className="admin-el-style-row">
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Warna Teks
                                                  </span>
                                                  <div className="admin-color-chip-row">
                                                    <input
                                                      type="color"
                                                      className="admin-color-swatch"
                                                      value={
                                                        el.color || "#13151F"
                                                      }
                                                      onChange={(e) =>
                                                        updateElement(
                                                          i,
                                                          "color",
                                                          e.target.value,
                                                          true
                                                        )
                                                      }
                                                    />
                                                    <span className="admin-color-hex tabular-nums">
                                                      {el.color || "#13151F"}
                                                    </span>
                                                  </div>
                                                </label>

                                                <div className="admin-el-field">
                                                  <span className="admin-label">
                                                    Latar Teks (Opsional)
                                                  </span>
                                                  <div className="admin-color-chip-row">
                                                    <input
                                                      type="color"
                                                      className="admin-color-swatch"
                                                      value={
                                                        el.bgColor || "#FFFFFF"
                                                      }
                                                      onChange={(e) =>
                                                        updateElement(
                                                          i,
                                                          "bgColor",
                                                          e.target.value,
                                                          true
                                                        )
                                                      }
                                                    />
                                                    <span className="admin-color-hex tabular-nums">
                                                      {el.bgColor || "Tanpa latar"}
                                                    </span>
                                                    {el.bgColor && (
                                                      <button
                                                        type="button"
                                                        className="admin-el-clear-btn"
                                                        onClick={() =>
                                                          updateElement(
                                                            i,
                                                            "bgColor",
                                                            "",
                                                            true
                                                          )
                                                        }
                                                        title="Hapus warna latar"
                                                      >
                                                        Hapus
                                                      </button>
                                                    )}
                                                  </div>
                                                </div>
                                              </div>

                                              <div className="admin-el-style-row is-three-col">
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Spasi Huruf
                                                  </span>
                                                  <input
                                                    type="number"
                                                    min={-4}
                                                    max={24}
                                                    step={0.5}
                                                    className="admin-input admin-input-num"
                                                    style={{ minHeight: 34 }}
                                                    value={
                                                      el.letterSpacing ?? 0
                                                    }
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "letterSpacing",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Tinggi Baris
                                                  </span>
                                                  <input
                                                    type="number"
                                                    min={0.9}
                                                    max={2.4}
                                                    step={0.1}
                                                    className="admin-input admin-input-num"
                                                    style={{ minHeight: 34 }}
                                                    value={el.lineHeight ?? 1.2}
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "lineHeight",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                                <label className="admin-el-field">
                                                  <span className="admin-label">
                                                    Radius (px)
                                                  </span>
                                                  <input
                                                    type="number"
                                                    min={0}
                                                    max={48}
                                                    className="admin-input admin-input-num"
                                                    style={{ minHeight: 34 }}
                                                    value={el.borderRadius ?? 0}
                                                    onChange={(e) =>
                                                      updateElement(
                                                        i,
                                                        "borderRadius",
                                                        e.target.value
                                                      )
                                                    }
                                                    onBlur={commitActiveLayout}
                                                  />
                                                </label>
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                      </>
                    )}

                    {layoutsSubTab === "groups" && (
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <div>
                            <h2 className="admin-panel-title">
                              Daftar Grup Frame
                            </h2>
                            <p className="admin-panel-desc">
                              Tamu akan memilih kartu grup terlebih dahulu
                              sebelum melihat desain frame di dalamnya. Unggah
                              thumbnail agar tiap kartu tampil lebih jelas.
                            </p>
                          </div>
                        </div>

                        {frameGroups.length === 0 ? (
                          <div
                            style={{
                              padding: "36px 20px",
                              textAlign: "center",
                              color: "#8E97B0",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              gap: 12,
                            }}
                          >
                            <p style={{ margin: 0, fontSize: 14 }}>
                              Belum ada grup frame. Buat grup seperti &ldquo;2
                              Foto&rdquo;, &ldquo;3 Foto&rdquo;, atau &ldquo;4
                              Foto&rdquo; untuk mengelompokkan frame.
                            </p>
                            <button
                              type="button"
                              className="admin-btn-primary"
                              onClick={() => openCreateGroupModal(false)}
                            >
                              <IconPlus size={15} />
                              <span>Buat Grup Pertama</span>
                            </button>
                          </div>
                        ) : (
                          <div className="admin-group-grid">
                            {frameGroups.map((group, idx) => {
                              const assignedCount = layouts.filter(
                                (l) => l.groupId === group.id
                              ).length;

                              return (
                                <div key={group.id} className="admin-group-card">
                                  <div className="admin-group-thumb-stage">
                                    {group.thumbnailUrl ? (
                                      <img
                                        src={group.thumbnailUrl}
                                        alt={group.name}
                                        referrerPolicy="no-referrer"
                                        className="admin-group-thumb-img"
                                      />
                                    ) : (
                                      <div className="admin-group-thumb-empty">
                                        <IconImagePlus size={22} />
                                        <span>
                                          Belum ada thumbnail · otomatis memakai
                                          pratinjau frame
                                        </span>
                                      </div>
                                    )}
                                  </div>

                                  <div className="admin-group-card-body">
                                    <div
                                      style={{
                                        display: "flex",
                                        gap: 8,
                                        flexWrap: "wrap",
                                      }}
                                    >
                                      <label
                                        className="admin-btn-secondary admin-btn-sm"
                                        style={{ flex: 1 }}
                                      >
                                        <IconImagePlus size={14} />
                                        <span>
                                          {group.thumbnailUrl
                                            ? "Ganti Thumbnail"
                                            : "Unggah Thumbnail"}
                                        </span>
                                        <input
                                          type="file"
                                          accept="image/png,image/jpeg,image/webp,image/gif"
                                          style={{ display: "none" }}
                                          onChange={(e) =>
                                            handleUploadGroupThumbnail(
                                              group.id,
                                              e
                                            )
                                          }
                                        />
                                      </label>
                                      {group.thumbnailUrl && (
                                        <button
                                          type="button"
                                          className="admin-btn-danger admin-btn-sm"
                                          onClick={() =>
                                            handleRemoveGroupThumbnail(group.id)
                                          }
                                          title="Hapus thumbnail grup"
                                        >
                                          <IconTrash size={14} />
                                        </button>
                                      )}
                                    </div>

                                    <div className="admin-field">
                                      <label
                                        htmlFor={`group-name-${group.id}`}
                                        className="admin-label"
                                      >
                                        Nama Grup
                                      </label>
                                      <input
                                        id={`group-name-${group.id}`}
                                        className="admin-input"
                                        maxLength={80}
                                        value={group.name}
                                        placeholder="Misal: 3 Foto"
                                        onChange={(e) =>
                                          updateFrameGroupField(
                                            group.id,
                                            "name",
                                            e.target.value
                                          )
                                        }
                                        onBlur={commitFrameGroups}
                                      />
                                    </div>

                                    <div className="admin-field">
                                      <label
                                        htmlFor={`group-desc-${group.id}`}
                                        className="admin-label"
                                      >
                                        Deskripsi Singkat (opsional)
                                      </label>
                                      <input
                                        id={`group-desc-${group.id}`}
                                        className="admin-input"
                                        maxLength={160}
                                        value={group.description || ""}
                                        placeholder="Misal: Strip 3 pose klasik"
                                        onChange={(e) =>
                                          updateFrameGroupField(
                                            group.id,
                                            "description",
                                            e.target.value
                                          )
                                        }
                                        onBlur={commitFrameGroups}
                                      />
                                    </div>
                                  </div>

                                  <div className="admin-group-card-foot">
                                    <span
                                      className="admin-panel-desc tabular-nums"
                                      style={{ margin: 0, fontWeight: 600 }}
                                    >
                                      {assignedCount} frame terhubung
                                    </span>
                                    <div
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 4,
                                      }}
                                    >
                                      <button
                                        type="button"
                                        className="admin-btn-icon"
                                        disabled={idx === 0}
                                        onClick={() =>
                                          moveFrameGroup(group.id, -1)
                                        }
                                        aria-label="Pindahkan grup ke atas"
                                        title="Geser lebih awal"
                                      >
                                        <IconChevronUp size={15} />
                                      </button>
                                      <button
                                        type="button"
                                        className="admin-btn-icon"
                                        disabled={idx === frameGroups.length - 1}
                                        onClick={() =>
                                          moveFrameGroup(group.id, 1)
                                        }
                                        aria-label="Pindahkan grup ke bawah"
                                        title="Geser lebih akhir"
                                      >
                                        <IconChevronDown size={15} />
                                      </button>
                                      <button
                                        type="button"
                                        className="admin-btn-danger admin-btn-sm"
                                        onClick={() =>
                                          deleteFrameGroup(group.id)
                                        }
                                        aria-label={`Hapus grup ${group.name}`}
                                        title="Hapus grup ini"
                                      >
                                        <IconTrash size={14} />
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* ==================================================== */}
                {/* TAB 2: STATUS PENYIMPANAN (NEXTCLOUD & LOKAL)        */}
                {/* ==================================================== */}
                {activeTab === "storage" && (
                  <>
                    <div className="admin-page-head">
                      <div>
                        <h1 className="admin-page-title">{activeMeta.title}</h1>
                        <p className="admin-page-sub">{activeMeta.subtitle}</p>
                      </div>
                      <div className="admin-actions-row">
                        <button
                          type="button"
                          className="admin-btn-primary"
                          onClick={handlePingNextcloud}
                          disabled={pingLoading}
                        >
                          <IconActivity size={16} />
                          <span>
                            {pingLoading ? "Mem-ping…" : "Ping Nextcloud"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={loadStatus}
                          disabled={statusLoading}
                        >
                          <IconRefresh size={15} />
                          <span>
                            {statusLoading ? "Memeriksa…" : "Periksa Ulang"}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="admin-storage-grid">
                      {/* Panel Nextcloud */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h2 className="admin-panel-title">
                            <IconCloud size={18} />
                            <span>Nextcloud WebDAV</span>
                          </h2>
                          <button
                            type="button"
                            className="admin-btn-secondary admin-btn-sm"
                            onClick={handlePingNextcloud}
                            disabled={pingLoading}
                          >
                            <IconActivity size={14} />
                            <span>{pingLoading ? "Ping…" : "Ping"}</span>
                          </button>
                        </div>

                        {status?.nextcloud?.configured ? (
                          status.nextcloud.connected ? (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: 8,
                              }}
                            >
                              <div className="admin-status-line admin-status-ok">
                                <IconCheck size={16} />
                                <span>Terhubung ke Nextcloud WebDAV</span>
                              </div>
                              {status.nextcloud.url && (
                                <div className="admin-panel-desc">
                                  Server:{" "}
                                  <code className="admin-code">
                                    {status.nextcloud.url}
                                  </code>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: 8,
                              }}
                            >
                              <div className="admin-status-line admin-status-warn">
                                <IconAlert size={16} />
                                <span>Gagal terhubung ke Nextcloud</span>
                              </div>
                              <p className="admin-panel-desc">
                                {status.nextcloud.detail}
                              </p>
                            </div>
                          )
                        ) : (
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 6,
                            }}
                          >
                            <div className="admin-status-line admin-status-muted">
                              <span>Belum dikonfigurasi (opsional)</span>
                            </div>
                            <p className="admin-panel-desc">
                              Mendukung pengunggahan otomatis serta tautan QR
                              publik melalui Nextcloud WebDAV API.
                            </p>
                          </div>
                        )}

                        {pingResult && (
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 10,
                            }}
                          >
                            <div className="admin-metrics-strip">
                              <div className="admin-metric-cell">
                                <span className="admin-metric-label">
                                  Status Ping
                                </span>
                                <span
                                  className={`admin-metric-val ${
                                    pingResult.authenticated
                                      ? "admin-status-ok"
                                      : pingResult.reachable
                                      ? "admin-status-warn"
                                      : "admin-status-error"
                                  }`}
                                >
                                  {!pingResult.configured
                                    ? "Belum diatur"
                                    : pingResult.authenticated
                                    ? "Online"
                                    : pingResult.reachable
                                    ? "Auth gagal"
                                    : "Offline"}
                                </span>
                              </div>

                              {pingResult.latencyMs !== null &&
                                pingResult.latencyMs !== undefined && (
                                  <div className="admin-metric-cell">
                                    <span className="admin-metric-label">
                                      Ping HTTP
                                    </span>
                                    <span className="admin-metric-val">
                                      {pingResult.latencyMs} ms
                                      {pingResult.httpStatus
                                        ? ` · ${pingResult.httpStatus}`
                                        : ""}
                                    </span>
                                  </div>
                                )}

                              {pingResult.webdavLatencyMs !== null &&
                                pingResult.webdavLatencyMs !== undefined && (
                                  <div className="admin-metric-cell">
                                    <span className="admin-metric-label">
                                      WebDAV
                                    </span>
                                    <span className="admin-metric-val">
                                      {pingResult.webdavLatencyMs} ms
                                      {pingResult.webdavStatus
                                        ? ` · ${pingResult.webdavStatus}`
                                        : ""}
                                    </span>
                                  </div>
                                )}

                              {pingResult.nextcloudVersion && (
                                <div className="admin-metric-cell">
                                  <span className="admin-metric-label">
                                    Versi
                                  </span>
                                  <span className="admin-metric-val">
                                    v{pingResult.nextcloudVersion}
                                  </span>
                                </div>
                              )}
                            </div>

                            {pingResult.detail && (
                              <p className="admin-panel-desc">
                                {pingResult.detail}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Panel Penyimpanan Lokal */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <h2 className="admin-panel-title">
                            <IconHardDrive size={18} />
                            <span>Penyimpanan Lokal</span>
                          </h2>
                        </div>

                        <div className="admin-status-line admin-status-ok">
                          <IconCheck size={16} />
                          <span>Selalu aktif (fail-safe)</span>
                        </div>

                        <div className="admin-field">
                          <span className="admin-metric-label">Direktori</span>
                          <code className="admin-code">
                            {status?.local?.directory || "./data"}
                          </code>
                        </div>

                        <p className="admin-panel-desc">
                          Setiap sesi foto selalu disimpan ke disk lokal terlebih
                          dahulu agar hasil cetak tidak hilang saat jaringan
                          terputus.
                        </p>
                      </div>
                    </div>

                    {/* Panel Tes Upload Gambar */}
                    <div className="admin-panel">
                      <div className="admin-panel-head">
                        <div>
                          <h2 className="admin-panel-title">
                            Tes Unggah Gambar
                          </h2>
                          <p className="admin-panel-desc">
                            Uji penyimpanan langsung ke folder{" "}
                            <code className="admin-code">_test/</code> di disk
                            lokal dan Nextcloud WebDAV.
                          </p>
                        </div>
                      </div>

                      <div className="admin-test-picker">
                        <input
                          ref={testUploadInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          style={{ display: "none" }}
                          onChange={handleSelectTestImage}
                        />

                        {testImage ? (
                          <>
                            <img
                              src={testImage.dataUrl}
                              alt="Pratinjau gambar uji"
                              className="admin-test-thumb"
                            />
                            <div style={{ flex: 1, minWidth: 160 }}>
                              <div
                                style={{
                                  fontSize: 14,
                                  fontWeight: 600,
                                  color: "#F3F5FA",
                                }}
                              >
                                {testImage.name}
                              </div>
                              <div className="admin-panel-desc tabular-nums">
                                {testImage.sizeKB} KB · Siap diunggah
                              </div>
                            </div>
                            <div className="admin-actions-row">
                              <button
                                type="button"
                                className="admin-btn-secondary admin-btn-sm"
                                onClick={() =>
                                  testUploadInputRef.current?.click()
                                }
                                disabled={testUploadLoading}
                              >
                                Ganti Gambar
                              </button>
                              <button
                                type="button"
                                className="admin-btn-ghost admin-btn-sm"
                                onClick={() => setTestImage(null)}
                                disabled={testUploadLoading}
                              >
                                Hapus
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="admin-btn-secondary"
                              onClick={() =>
                                testUploadInputRef.current?.click()
                              }
                              disabled={testUploadLoading}
                            >
                              <IconImagePlus size={16} />
                              <span>Pilih Gambar Uji (Opsional)</span>
                            </button>
                            <span className="admin-panel-desc">
                              Mendukung PNG, JPG, WebP, GIF. Jika dikosongkan,
                              sistem otomatis membuat gambar sampel.
                            </span>
                          </>
                        )}
                      </div>

                      <div className="admin-actions-row">
                        <button
                          type="button"
                          className="admin-btn-primary"
                          disabled={testUploadLoading}
                          onClick={() => handleRunStorageTestUpload("both")}
                        >
                          <IconUpload size={16} />
                          <span>
                            {testUploadLoading && testUploadTarget === "both"
                              ? "Mengunggah ke keduanya…"
                              : "Tes Upload ke Keduanya"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          disabled={testUploadLoading}
                          onClick={() => handleRunStorageTestUpload("local")}
                        >
                          <IconHardDrive size={15} />
                          <span>
                            {testUploadLoading && testUploadTarget === "local"
                              ? "Mengunggah…"
                              : "Lokal Saja"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          disabled={testUploadLoading}
                          onClick={() =>
                            handleRunStorageTestUpload("nextcloud")
                          }
                        >
                          <IconCloud size={15} />
                          <span>
                            {testUploadLoading &&
                            testUploadTarget === "nextcloud"
                              ? "Mengunggah…"
                              : "Nextcloud Saja"}
                          </span>
                        </button>
                      </div>

                      {testUploadResult && (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 12,
                          }}
                        >
                          {testUploadResult.error ? (
                            <div className="admin-result-block is-fail">
                              <div className="admin-status-line admin-status-error">
                                <IconAlert size={16} />
                                <span>Tes unggah gagal</span>
                              </div>
                              <p className="admin-panel-desc">
                                {testUploadResult.error}
                              </p>
                            </div>
                          ) : (
                            <>
                              <div className="admin-panel-desc">
                                File uji:{" "}
                                <code className="admin-code">
                                  {testUploadResult.fileName}
                                </code>{" "}
                                <span className="tabular-nums">
                                  ({testUploadResult.sizeKB} KB)
                                </span>
                              </div>

                              <div className="admin-test-results">
                                {testUploadResult.local?.attempted && (
                                  <div
                                    className={`admin-result-block ${
                                      testUploadResult.local.ok
                                        ? "is-ok"
                                        : "is-fail"
                                    }`}
                                  >
                                    <div className="admin-result-head">
                                      <span
                                        className={`admin-status-line ${
                                          testUploadResult.local.ok
                                            ? "admin-status-ok"
                                            : "admin-status-error"
                                        }`}
                                      >
                                        {testUploadResult.local.ok ? (
                                          <IconCheck size={15} />
                                        ) : (
                                          <IconAlert size={15} />
                                        )}
                                        <span>
                                          Penyimpanan Lokal:{" "}
                                          {testUploadResult.local.ok
                                            ? "Berhasil"
                                            : "Gagal"}
                                        </span>
                                      </span>
                                      {testUploadResult.local.durationMs !==
                                        undefined && (
                                        <span className="admin-metric-val">
                                          {testUploadResult.local.durationMs} ms
                                        </span>
                                      )}
                                    </div>
                                    {testUploadResult.local.path && (
                                      <div className="admin-panel-desc">
                                        Path:{" "}
                                        <code className="admin-code">
                                          {testUploadResult.local.path}
                                        </code>
                                      </div>
                                    )}
                                    {testUploadResult.local.error && (
                                      <p className="admin-panel-desc">
                                        {testUploadResult.local.error}
                                      </p>
                                    )}
                                  </div>
                                )}

                                {testUploadResult.nextcloud?.attempted && (
                                  <div
                                    className={`admin-result-block ${
                                      testUploadResult.nextcloud.ok
                                        ? "is-ok"
                                        : testUploadResult.nextcloud.configured
                                        ? "is-fail"
                                        : ""
                                    }`}
                                  >
                                    <div className="admin-result-head">
                                      <span
                                        className={`admin-status-line ${
                                          testUploadResult.nextcloud.ok
                                            ? "admin-status-ok"
                                            : !testUploadResult.nextcloud
                                                .configured
                                            ? "admin-status-muted"
                                            : "admin-status-error"
                                        }`}
                                      >
                                        {testUploadResult.nextcloud.ok ? (
                                          <IconCheck size={15} />
                                        ) : (
                                          <IconAlert size={15} />
                                        )}
                                        <span>
                                          Nextcloud WebDAV:{" "}
                                          {testUploadResult.nextcloud.ok
                                            ? "Berhasil"
                                            : !testUploadResult.nextcloud
                                                .configured
                                            ? "Belum diatur"
                                            : "Gagal"}
                                        </span>
                                      </span>
                                      {testUploadResult.nextcloud.durationMs !==
                                        undefined &&
                                        testUploadResult.nextcloud
                                          .configured && (
                                          <span className="admin-metric-val">
                                            {
                                              testUploadResult.nextcloud
                                                .durationMs
                                            }{" "}
                                            ms
                                          </span>
                                        )}
                                    </div>
                                    {testUploadResult.nextcloud.fullPath && (
                                      <div className="admin-panel-desc">
                                        Remote:{" "}
                                        <code className="admin-code">
                                          {testUploadResult.nextcloud.fullPath}
                                        </code>
                                      </div>
                                    )}
                                    {testUploadResult.nextcloud.shareUrl &&
                                      isSafeHttpUrl(
                                        testUploadResult.nextcloud.shareUrl
                                      ) && (
                                        <div
                                          style={{
                                            display: "flex",
                                            alignItems: "center",
                                            gap: 6,
                                          }}
                                        >
                                          <a
                                            href={
                                              testUploadResult.nextcloud
                                                .shareUrl
                                            }
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="admin-link"
                                          >
                                            Buka tautan share Nextcloud
                                          </a>
                                          <IconExternal size={13} />
                                        </div>
                                      )}
                                    {testUploadResult.nextcloud.error && (
                                      <p className="admin-panel-desc">
                                        {testUploadResult.nextcloud.error}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* ==================================================== */}
                {/* TAB 3: TEMA BACKGROUND                               */}
                {/* ==================================================== */}
                {activeTab === "backgrounds" && (
                  <>
                    <div className="admin-page-head">
                      <div>
                        <h1 className="admin-page-title">{activeMeta.title}</h1>
                        <p className="admin-page-sub">{activeMeta.subtitle}</p>
                      </div>
                      <div className="admin-actions-row">
                        <label className="admin-btn-primary">
                          <IconImagePlus size={16} />
                          <span>Unggah Gambar</span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*"
                            multiple
                            style={{ display: "none" }}
                            onChange={handleUploadNewBackgroundImages}
                          />
                        </label>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={() => {
                            const newBg = {
                              id: `bg-${Date.now()}`,
                              name: "Warna Baru",
                              thumbColor: "#F3C9BE",
                            };
                            saveBackgrounds(
                              [...backgrounds, newBg],
                              "Tema warna ditambahkan"
                            );
                          }}
                        >
                          <IconPlus size={15} />
                          <span>Warna Polos</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={() => handleExportPreset("backgrounds")}
                          title="Ekspor hanya daftar background ke JSON"
                        >
                          <IconDownload size={15} />
                          <span>Ekspor</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={() => presetImportInputRef.current?.click()}
                          title="Impor preset JSON"
                        >
                          <IconUpload size={15} />
                          <span>Impor JSON</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-ghost"
                          onClick={() => requestResetDefaults("backgrounds")}
                          title="Pulihkan seluruh background bawaan"
                        >
                          <IconRotateCcw size={15} />
                          <span>Pulihkan</span>
                        </button>
                      </div>
                    </div>

                    <div className="admin-bg-grid">
                      {backgrounds.map((bg) => {
                        const hasImage = Boolean(bg.imageUrl);
                        const fitMode =
                          bg.fitMode === "contain" ? "contain" : "cover";

                        return (
                          <div key={bg.id} className="admin-bg-tile">
                            <div
                              className="admin-bg-stage"
                              style={{
                                backgroundColor: bg.thumbColor || "#1C2030",
                              }}
                            >
                              {hasImage && (
                                <img
                                  src={bg.imageUrl}
                                  alt={bg.name}
                                  className="admin-bg-img"
                                  style={{ objectFit: fitMode }}
                                />
                              )}
                            </div>

                            <div className="admin-bg-body">
                              <div className="admin-bg-meta-bar">
                                <span>
                                  {hasImage ? "Latar gambar" : "Warna polos"}
                                </span>
                                <span className="tabular-nums">
                                  {hasImage && bg.imageWidth && bg.imageHeight
                                    ? `${bg.imageWidth}×${bg.imageHeight}`
                                    : (bg.thumbColor || "#1C2030").toUpperCase()}
                                </span>
                              </div>

                              {/* Pratinjau proporsional lintas frame */}
                              {hasImage && layouts.length > 0 && (
                                <div className="admin-mini-frames">
                                  {layouts.slice(0, 4).map((l) => {
                                    const cw = l.canvasWidth || 1200;
                                    const ch = l.canvasHeight || 1800;
                                    const ratio = cw / ch;
                                    const h = 34;
                                    const w = Math.max(
                                      12,
                                      Math.min(44, Math.round(h * ratio))
                                    );
                                    return (
                                      <div
                                        key={l.id}
                                        className="admin-mini-frame-col"
                                        title={`${l.name} (${cw}×${ch})`}
                                      >
                                        <div
                                          className="admin-mini-frame-box"
                                          style={{
                                            width: w,
                                            height: h,
                                            backgroundColor:
                                              bg.thumbColor || "#1C2030",
                                          }}
                                        >
                                          <img
                                            src={bg.imageUrl}
                                            alt=""
                                            style={{
                                              width: "100%",
                                              height: "100%",
                                              objectFit: fitMode,
                                              display: "block",
                                            }}
                                          />
                                        </div>
                                        <span className="admin-mini-frame-cap">
                                          {l.paperHint || l.name}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              <div className="admin-field">
                                <label className="admin-label">Nama Tema</label>
                                <input
                                  className="admin-input"
                                  value={bg.name}
                                  onChange={(e) => {
                                    const next = backgrounds.map((b) =>
                                      b.id === bg.id
                                        ? { ...b, name: e.target.value }
                                        : b
                                    );
                                    setBackgrounds(next);
                                  }}
                                  onBlur={() => saveBackgrounds(backgrounds)}
                                />
                              </div>

                              <div className="admin-field">
                                <span className="admin-label">
                                  Gambar Latar
                                </span>
                                <div className="admin-actions-row">
                                  <label
                                    className="admin-btn-secondary admin-btn-sm"
                                    style={{ flex: 1 }}
                                  >
                                    <IconImagePlus size={14} />
                                    <span>
                                      {hasImage
                                        ? "Ganti Gambar"
                                        : "Unggah Gambar"}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*"
                                      style={{ display: "none" }}
                                      onChange={(e) =>
                                        handleReplaceBackgroundImage(bg.id, e)
                                      }
                                    />
                                  </label>
                                  {hasImage && (
                                    <button
                                      type="button"
                                      className="admin-btn-ghost admin-btn-sm"
                                      onClick={() => {
                                        const next = backgrounds.map((b) => {
                                          if (b.id !== bg.id) return b;
                                          const copy = { ...b };
                                          delete copy.imageUrl;
                                          delete copy.imageWidth;
                                          delete copy.imageHeight;
                                          return copy;
                                        });
                                        saveBackgrounds(
                                          next,
                                          "Gambar latar dihapus"
                                        );
                                      }}
                                    >
                                      Hapus Gambar
                                    </button>
                                  )}
                                </div>
                              </div>

                              {hasImage && (
                                <div className="admin-field">
                                  <span className="admin-label">
                                    Mode Skala per Frame
                                  </span>
                                  <div className="admin-segmented">
                                    <button
                                      type="button"
                                      className={`admin-seg-btn ${
                                        fitMode === "cover" ? "is-active" : ""
                                      }`}
                                      onClick={() => {
                                        const next = backgrounds.map((b) =>
                                          b.id === bg.id
                                            ? { ...b, fitMode: "cover" }
                                            : b
                                        );
                                        saveBackgrounds(next);
                                      }}
                                    >
                                      Isi Penuh
                                    </button>
                                    <button
                                      type="button"
                                      className={`admin-seg-btn ${
                                        fitMode === "contain" ? "is-active" : ""
                                      }`}
                                      onClick={() => {
                                        const next = backgrounds.map((b) =>
                                          b.id === bg.id
                                            ? { ...b, fitMode: "contain" }
                                            : b
                                        );
                                        saveBackgrounds(next);
                                      }}
                                    >
                                      Muat Utuh
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 10,
                                  marginTop: "auto",
                                  paddingTop: 6,
                                  borderTop: "1px solid #252B3E",
                                }}
                              >
                                <label className="admin-color-row">
                                  <input
                                    type="color"
                                    className="admin-color-swatch"
                                    value={bg.thumbColor || "#1C2030"}
                                    onChange={(e) => {
                                      const next = backgrounds.map((b) =>
                                        b.id === bg.id
                                          ? { ...b, thumbColor: e.target.value }
                                          : b
                                      );
                                      saveBackgrounds(next);
                                    }}
                                  />
                                  <span className="admin-panel-desc">
                                    {hasImage ? "Fallback" : "Warna"}
                                  </span>
                                </label>

                                <button
                                  type="button"
                                  className="admin-btn-danger admin-btn-sm"
                                  onClick={() =>
                                    saveBackgrounds(
                                      backgrounds.filter((b) => b.id !== bg.id),
                                      "Tema dihapus"
                                    )
                                  }
                                >
                                  <IconTrash size={14} />
                                  <span>Hapus</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* ==================================================== */}
                {/* TAB 4: KOLEKSI STIKER                                */}
                {/* ==================================================== */}
                {activeTab === "stickers" && (
                  <>
                    <div className="admin-page-head">
                      <div>
                        <h1 className="admin-page-title">{activeMeta.title}</h1>
                        <p className="admin-page-sub">{activeMeta.subtitle}</p>
                      </div>
                      <div className="admin-actions-row">
                        <label className="admin-btn-primary">
                          <IconPlus size={16} />
                          <span>Unggah Stiker PNG</span>
                          <input
                            type="file"
                            accept="image/png,image/webp,image/svg+xml"
                            style={{ display: "none" }}
                            onChange={handleUploadSticker}
                          />
                        </label>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={() => handleExportPreset("stickers")}
                          title="Ekspor hanya koleksi stiker ke JSON"
                        >
                          <IconDownload size={15} />
                          <span>Ekspor</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary"
                          onClick={() => presetImportInputRef.current?.click()}
                          title="Impor preset JSON"
                        >
                          <IconUpload size={15} />
                          <span>Impor JSON</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-ghost"
                          onClick={() => requestResetDefaults("stickers")}
                          title="Pulihkan seluruh stiker bawaan"
                        >
                          <IconRotateCcw size={15} />
                          <span>Pulihkan</span>
                        </button>
                      </div>
                    </div>

                    <div className="admin-sticker-grid">
                      {stickers.map((s) => (
                        <div key={s.id} className="admin-sticker-tile">
                          <div className="admin-sticker-stage">
                            <img
                              src={s.src}
                              alt={s.name}
                              className="admin-sticker-img"
                            />
                          </div>
                          <div className="admin-sticker-body">
                            <div className="admin-field">
                              <label className="admin-label">Nama Stiker</label>
                              <input
                                className="admin-input"
                                value={s.name}
                                onChange={(e) => {
                                  const next = stickers.map((item) =>
                                    item.id === s.id
                                      ? { ...item, name: e.target.value }
                                      : item
                                  );
                                  setStickers(next);
                                }}
                                onBlur={() => saveStickers(stickers)}
                              />
                            </div>
                            <div className="admin-sticker-foot">
                              <span
                                className="admin-panel-desc tabular-nums"
                                style={{ fontSize: 12 }}
                              >
                                {s.width || 200} × {s.height || 200} px
                              </span>
                              <button
                                type="button"
                                className="admin-btn-danger admin-btn-sm"
                                onClick={() =>
                                  saveStickers(
                                    stickers.filter((item) => item.id !== s.id),
                                    "Stiker dihapus"
                                  )
                                }
                              >
                                <IconTrash size={14} />
                                <span>Hapus</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {/* ==================================================== */}
                {/* TAB 5: STATISTIK PENGUNJUNG & PENGGUNAAN FRAME       */}
                {/* ==================================================== */}
                {activeTab === "stats" && (() => {
                  const periodKey = frameStatsPeriod;
                  const periodLabel =
                    periodKey === "today"
                      ? "Hari ini"
                      : periodKey === "thisMonth"
                      ? "Bulan ini"
                      : "Semua waktu";

                  const rawFrames = Array.isArray(frameStats?.frames)
                    ? frameStats.frames
                    : [];
                  const sortedFrames = [...rawFrames].sort((a, b) => {
                    const diff = (b[periodKey] || 0) - (a[periodKey] || 0);
                    if (diff !== 0) return diff;
                    if (b.allTime !== a.allTime) return b.allTime - a.allTime;
                    return (a.name || "").localeCompare(b.name || "", "id-ID");
                  });

                  const periodTotal = Number(
                    frameStats?.totals?.[periodKey] || 0
                  );
                  const maxCount = sortedFrames.reduce(
                    (max, f) => Math.max(max, Number(f[periodKey] || 0)),
                    0
                  );
                  const topFrame =
                    sortedFrames.length > 0 &&
                    Number(sortedFrames[0][periodKey] || 0) > 0
                      ? sortedFrames[0]
                      : null;
                  const usedFrameCount = sortedFrames.filter(
                    (f) => Number(f[periodKey] || 0) > 0
                  ).length;

                  const formatLastUsed = (iso) => {
                    if (!iso) return "Belum pernah dipakai";
                    try {
                      return (
                        "Terakhir " +
                        new Intl.DateTimeFormat("id-ID", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "Asia/Jakarta",
                        }).format(new Date(iso)) +
                        " WIB"
                      );
                    } catch {
                      return "Pernah dipakai";
                    }
                  };

                  return (
                    <>
                      <div className="admin-page-head">
                        <div>
                          <h1 className="admin-page-title">
                            {activeMeta.title}
                          </h1>
                          <p className="admin-page-sub">
                            {activeMeta.subtitle}
                          </p>
                        </div>
                        <div className="admin-actions-row">
                          <button
                            type="button"
                            className="admin-btn-secondary"
                            disabled={frameStatsLoading || visitorStatsLoading}
                            onClick={() => {
                              loadVisitorStats(false);
                              loadFrameStats(false);
                            }}
                          >
                            <IconRefresh size={15} />
                            <span>
                              {frameStatsLoading ? "Memuat…" : "Perbarui"}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="admin-btn-ghost"
                            disabled={
                              resettingFrameStats ||
                              Number(frameStats?.totals?.allTime || 0) === 0
                            }
                            onClick={() => setResetFrameStatsConfirm(true)}
                            title="Atur ulang seluruh hitungan statistik frame ke 0"
                          >
                            <IconRotateCcw size={15} />
                            <span>Reset Statistik</span>
                          </button>
                        </div>
                      </div>

                      {/* Ringkasan Statistik Pengunjung */}
                      <div
                        className="admin-panel"
                        style={{ marginBottom: 20 }}
                      >
                        <div className="admin-panel-head">
                          <div>
                            <h2 className="admin-panel-title">
                              Statistik pengunjung
                            </h2>
                            <p className="admin-panel-desc">
                              Perangkat aktif saat ini serta total pengunjung
                              unik (WIB).
                            </p>
                          </div>
                        </div>

                        <div className="admin-visitor-stats-grid">
                          <div className="admin-visitor-stat-card">
                            <div className="admin-visitor-stat-label">
                              <span
                                className="admin-visitor-dot"
                                aria-hidden="true"
                              />
                              <span>Online sekarang</span>
                            </div>
                            <div className="admin-visitor-stat-value tabular-nums">
                              {visitorStats
                                ? Number(
                                    visitorStats.online || 0
                                  ).toLocaleString("id-ID")
                                : "—"}
                            </div>
                            <div className="admin-visitor-stat-sub">
                              Aktif dalam 60 detik terakhir
                            </div>
                          </div>

                          <div className="admin-visitor-stat-card">
                            <div className="admin-visitor-stat-label">
                              <span>Pengunjung hari ini</span>
                            </div>
                            <div className="admin-visitor-stat-value tabular-nums">
                              {visitorStats
                                ? Number(
                                    visitorStats.today || 0
                                  ).toLocaleString("id-ID")
                                : "—"}
                            </div>
                            <div className="admin-visitor-stat-sub">
                              {visitorStats?.todayDate
                                ? new Intl.DateTimeFormat("id-ID", {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                  }).format(
                                    new Date(
                                      `${visitorStats.todayDate}T00:00:00+07:00`
                                    )
                                  )
                                : "Hari ini (WIB)"}
                            </div>
                          </div>

                          <div className="admin-visitor-stat-card">
                            <div className="admin-visitor-stat-label">
                              <span>Pengunjung bulan ini</span>
                            </div>
                            <div className="admin-visitor-stat-value tabular-nums">
                              {visitorStats
                                ? Number(
                                    visitorStats.thisMonth || 0
                                  ).toLocaleString("id-ID")
                                : "—"}
                            </div>
                            <div className="admin-visitor-stat-sub">
                              {visitorStats?.currentMonth
                                ? new Intl.DateTimeFormat("id-ID", {
                                    month: "long",
                                    year: "numeric",
                                  }).format(
                                    new Date(
                                      `${visitorStats.currentMonth}-01T00:00:00+07:00`
                                    )
                                  )
                                : "Bulan berjalan"}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Statistik Penggunaan Frame */}
                      <div className="admin-panel">
                        <div className="admin-frame-stats-controls">
                          <div>
                            <h2 className="admin-panel-title">
                              Statistik penggunaan frame
                            </h2>
                            <p className="admin-panel-desc">
                              Dihitung otomatis setiap kali sesi foto selesai
                              disimpan ({periodLabel.toLowerCase()}).
                            </p>
                          </div>

                          <div
                            className="admin-mode-segmented"
                            role="group"
                            aria-label="Filter periode statistik frame"
                          >
                            {[
                              { key: "today", label: "Hari Ini" },
                              { key: "thisMonth", label: "Bulan Ini" },
                              { key: "allTime", label: "Semua" },
                            ].map((opt) => (
                              <button
                                key={opt.key}
                                type="button"
                                className={`admin-mode-btn ${
                                  frameStatsPeriod === opt.key
                                    ? "is-active"
                                    : ""
                                }`}
                                aria-pressed={frameStatsPeriod === opt.key}
                                onClick={() => setFrameStatsPeriod(opt.key)}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="admin-visitor-stats-grid">
                          <div className="admin-visitor-stat-card">
                            <div className="admin-visitor-stat-label">
                              <span>Total penggunaan ({periodLabel})</span>
                            </div>
                            <div className="admin-visitor-stat-value tabular-nums">
                              {frameStats
                                ? periodTotal.toLocaleString("id-ID")
                                : "—"}
                            </div>
                            <div className="admin-visitor-stat-sub">
                              Sesi selesai tersimpan
                            </div>
                          </div>

                          <div className="admin-visitor-stat-card">
                            <div className="admin-visitor-stat-label">
                              <span>Frame terfavorit</span>
                            </div>
                            <div
                              className="admin-visitor-stat-value"
                              style={{
                                fontSize: topFrame ? 20 : 28,
                                lineHeight: 1.25,
                                wordBreak: "break-word",
                              }}
                            >
                              {topFrame ? topFrame.name : "—"}
                            </div>
                            <div className="admin-visitor-stat-sub tabular-nums">
                              {topFrame && periodTotal > 0
                                ? `${Number(
                                    topFrame[periodKey] || 0
                                  ).toLocaleString("id-ID")}× (${Math.round(
                                    (Number(topFrame[periodKey] || 0) /
                                      periodTotal) *
                                      100
                                  )}%)`
                                : "Belum ada data"}
                            </div>
                          </div>

                          <div className="admin-visitor-stat-card">
                            <div className="admin-visitor-stat-label">
                              <span>Frame terpakai</span>
                            </div>
                            <div className="admin-visitor-stat-value tabular-nums">
                              {frameStats
                                ? `${usedFrameCount} / ${
                                    frameStats.activeFrameCount ??
                                    layouts.length
                                  }`
                                : "—"}
                            </div>
                            <div className="admin-visitor-stat-sub">
                              Dari total frame aktif saat ini
                            </div>
                          </div>
                        </div>

                        {sortedFrames.length === 0 ? (
                          <div className="admin-frame-stat-empty">
                            Belum ada frame yang terdaftar.
                          </div>
                        ) : (
                          <div className="admin-frame-stats-list">
                            {sortedFrames.map((item, idx) => {
                              const count = Number(item[periodKey] || 0);
                              const sharePct =
                                periodTotal > 0
                                  ? Math.round((count / periodTotal) * 100)
                                  : 0;
                              const barPct =
                                maxCount > 0
                                  ? Math.max(
                                      count > 0 ? 4 : 0,
                                      Math.round((count / maxCount) * 100)
                                    )
                                  : 0;
                              const isTop = idx === 0 && count > 0;
                              const metaParts = [];
                              if (item.paperSize) metaParts.push(item.paperSize);
                              if (item.requiredShots) {
                                metaParts.push(`${item.requiredShots} foto`);
                              }
                              metaParts.push(formatLastUsed(item.lastUsedAt));

                              return (
                                <div
                                  key={item.id}
                                  className={`admin-frame-stat-row ${
                                    isTop ? "is-top" : ""
                                  }`}
                                >
                                  <div className="admin-frame-stat-head">
                                    <div className="admin-frame-stat-title-wrap">
                                      <span
                                        className={`admin-frame-stat-rank tabular-nums ${
                                          isTop ? "is-top" : ""
                                        }`}
                                      >
                                        #{idx + 1}
                                      </span>
                                      <div style={{ minWidth: 0 }}>
                                        <div className="admin-frame-stat-name">
                                          <span>{item.name}</span>
                                          {item.deleted && (
                                            <span className="admin-frame-stat-deleted">
                                              Dihapus
                                            </span>
                                          )}
                                        </div>
                                        <div className="admin-frame-stat-meta">
                                          {metaParts.join(" · ")}
                                        </div>
                                      </div>
                                    </div>

                                    <div className="admin-frame-stat-numbers tabular-nums">
                                      <span className="admin-frame-stat-count">
                                        {count.toLocaleString("id-ID")}×
                                      </span>
                                      <span className="admin-frame-stat-pct">
                                        {sharePct}%
                                      </span>
                                    </div>
                                  </div>

                                  <div
                                    className="admin-frame-stat-bar-track"
                                    aria-hidden="true"
                                  >
                                    <div
                                      className={`admin-frame-stat-bar-fill ${
                                        isTop ? "is-top" : ""
                                      }`}
                                      style={{ width: `${barPct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}

                {/* ==================================================== */}
                {/* TAB 6: SETTINGS (LOGO & NAMA PHOTOBOX)               */}
                {/* ==================================================== */}
                {activeTab === "settings" && (
                  <>
                    <div className="admin-page-head">
                      <div>
                        <h1 className="admin-page-title">{activeMeta.title}</h1>
                        <p className="admin-page-sub">{activeMeta.subtitle}</p>
                      </div>
                      <div className="admin-actions-row">
                        <button
                          type="button"
                          className="admin-btn-primary"
                          disabled={savingSettings}
                          onClick={() => saveSettings(settings)}
                        >
                          <IconCheck size={16} />
                          <span>
                            {savingSettings
                              ? "Menyimpan…"
                              : "Simpan Perubahan"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn-ghost"
                          disabled={savingSettings}
                          onClick={() => requestResetDefaults("settings")}
                        >
                          <IconRotateCcw size={15} />
                          <span>Pulihkan</span>
                        </button>
                      </div>
                    </div>

                    {/* Statistik Pengunjung (Online, Hari ini, Bulan ini) */}
                    <div
                      className="admin-panel"
                      style={{ marginBottom: 20 }}
                    >
                      <div className="admin-panel-head">
                        <div>
                          <h2 className="admin-panel-title">
                            Statistik pengunjung
                          </h2>
                          <p className="admin-panel-desc">
                            Jumlah perangkat yang sedang aktif serta total
                            pengunjung unik harian (WIB).
                          </p>
                        </div>
                        <button
                          type="button"
                          className="admin-btn-ghost"
                          disabled={visitorStatsLoading}
                          onClick={() => loadVisitorStats(false)}
                        >
                          <IconRefresh size={15} />
                          <span>
                            {visitorStatsLoading ? "Memuat…" : "Perbarui"}
                          </span>
                        </button>
                      </div>

                      <div className="admin-visitor-stats-grid">
                        <div className="admin-visitor-stat-card">
                          <div className="admin-visitor-stat-label">
                            <span
                              className="admin-visitor-dot"
                              aria-hidden="true"
                            />
                            <span>Online sekarang</span>
                          </div>
                          <div className="admin-visitor-stat-value tabular-nums">
                            {visitorStats
                              ? Number(visitorStats.online || 0).toLocaleString(
                                  "id-ID"
                                )
                              : "—"}
                          </div>
                          <div className="admin-visitor-stat-sub">
                            Aktif dalam 60 detik terakhir
                          </div>
                        </div>

                        <div className="admin-visitor-stat-card">
                          <div className="admin-visitor-stat-label">
                            <span>Pengunjung hari ini</span>
                          </div>
                          <div className="admin-visitor-stat-value tabular-nums">
                            {visitorStats
                              ? Number(visitorStats.today || 0).toLocaleString(
                                  "id-ID"
                                )
                              : "—"}
                          </div>
                          <div className="admin-visitor-stat-sub">
                            {visitorStats?.todayDate
                              ? new Intl.DateTimeFormat("id-ID", {
                                  day: "numeric",
                                  month: "short",
                                  year: "numeric",
                                }).format(
                                  new Date(`${visitorStats.todayDate}T00:00:00+07:00`)
                                )
                              : "Hari ini (WIB)"}
                          </div>
                        </div>

                        <div className="admin-visitor-stat-card">
                          <div className="admin-visitor-stat-label">
                            <span>Pengunjung bulan ini</span>
                          </div>
                          <div className="admin-visitor-stat-value tabular-nums">
                            {visitorStats
                              ? Number(
                                  visitorStats.thisMonth || 0
                                ).toLocaleString("id-ID")
                              : "—"}
                          </div>
                          <div className="admin-visitor-stat-sub">
                            {visitorStats?.currentMonth
                              ? new Intl.DateTimeFormat("id-ID", {
                                  month: "long",
                                  year: "numeric",
                                }).format(
                                  new Date(
                                    `${visitorStats.currentMonth}-01T00:00:00+07:00`
                                  )
                                )
                              : "Bulan berjalan"}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="admin-settings-grid">
                      {/* Kolom Kiri: Mode Operasi + Form Identitas */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <div>
                            <h2 className="admin-panel-title">Mode Operasi</h2>
                            <p className="admin-panel-desc">
                              Pilih antara mode Normal (penuh) atau Kiosk untuk
                              perangkat bilik publik.
                            </p>
                          </div>
                        </div>

                        <div className="admin-field">
                          <div
                            className="admin-mode-segmented is-lg"
                            role="group"
                            aria-label="Pilih mode Normal atau Kiosk"
                          >
                            <button
                              type="button"
                              className={`admin-mode-btn ${
                                settings.mode !== "kiosk" ? "is-active" : ""
                              }`}
                              aria-pressed={settings.mode !== "kiosk"}
                              disabled={savingSettings}
                              onClick={() => handleToggleMode("normal")}
                            >
                              Normal
                            </button>
                            <button
                              type="button"
                              className={`admin-mode-btn ${
                                settings.mode === "kiosk" ? "is-active" : ""
                              }`}
                              aria-pressed={settings.mode === "kiosk"}
                              disabled={savingSettings}
                              onClick={() => handleToggleMode("kiosk")}
                            >
                              Kiosk
                            </button>
                          </div>
                          <span className="admin-panel-desc">
                            {settings.mode === "kiosk"
                              ? "Mode Kiosk aktif: unggah file dari perangkat, tombol unduh lokal, salin tautan, dan buka tab baru disembunyikan. Tamu hanya memindai QR atau cetak."
                              : "Mode Normal aktif: seluruh fitur standar tersedia termasuk unggah foto perangkat, unduh lokal, salin tautan, dan buka tab baru."}
                          </span>
                        </div>

                        <hr className="admin-divider" />

                        <div className="admin-panel-head">
                          <div>
                            <h2 className="admin-panel-title">
                              Batas Pengambilan Foto
                            </h2>
                            <p className="admin-panel-desc">
                              Atur jumlah maksimal foto yang bisa diambil tamu
                              dalam satu sesi (0 = tak terhingga).
                            </p>
                          </div>
                        </div>

                        <div className="admin-field">
                          <label
                            htmlFor="admin-max-photos"
                            className="admin-label"
                          >
                            Maksimal Foto per Sesi
                          </label>
                          <div
                            className="admin-actions-row"
                            style={{ alignItems: "center", gap: 8 }}
                          >
                            <input
                              id="admin-max-photos"
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              className="admin-input tabular-nums"
                              style={{ maxWidth: 140 }}
                              value={
                                settings.maxPhotos === ""
                                  ? ""
                                  : settings.maxPhotos ?? 15
                              }
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === "") {
                                  setSettings((prev) => ({
                                    ...prev,
                                    maxPhotos: "",
                                  }));
                                  return;
                                }
                                const parsed = Math.max(
                                  0,
                                  Math.floor(Number(raw) || 0)
                                );
                                setSettings((prev) => ({
                                  ...prev,
                                  maxPhotos: parsed,
                                }));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  saveSettings(
                                    settings,
                                    "Batas foto tersimpan"
                                  );
                                }
                              }}
                              onBlur={() =>
                                saveSettings(settings, "Batas foto tersimpan")
                              }
                            />
                            <button
                              type="button"
                              className="admin-btn-secondary"
                              disabled={
                                savingSettings || settings.maxPhotos === 0
                              }
                              onClick={() =>
                                saveSettings(
                                  { ...settings, maxPhotos: 0 },
                                  "Batas foto diatur ke tak terhingga"
                                )
                              }
                            >
                              Tak terhingga (0)
                            </button>
                            <button
                              type="button"
                              className="admin-btn-secondary"
                              disabled={
                                savingSettings || settings.maxPhotos === 15
                              }
                              onClick={() =>
                                saveSettings(
                                  { ...settings, maxPhotos: 15 },
                                  "Batas foto dikembalikan ke default (15)"
                                )
                              }
                            >
                              Default (15)
                            </button>
                          </div>
                          <span className="admin-panel-desc">
                            {Number(settings.maxPhotos) === 0 &&
                            settings.maxPhotos !== ""
                              ? "Saat ini: tak terhingga — tamu bebas mengambil foto tanpa batas."
                              : `Saat ini: maksimal ${
                                  settings.maxPhotos === ""
                                    ? 15
                                    : settings.maxPhotos
                                } foto per sesi. Isi 0 untuk tanpa batas (default: 15).`}
                          </span>
                        </div>

                        <hr className="admin-divider" />

                        <div className="admin-panel-head">
                          <div>
                            <h2 className="admin-panel-title">
                              Identitas Photobox
                            </h2>
                            <p className="admin-panel-desc">
                              Logo dan nama tampil di bagian atas idle page
                              serta label strip pratinjau.
                            </p>
                          </div>
                        </div>

                        <div className="admin-field">
                          <label
                            htmlFor="admin-booth-name"
                            className="admin-label"
                          >
                            Nama Photobox
                          </label>
                          <input
                            id="admin-booth-name"
                            className="admin-input"
                            maxLength={80}
                            placeholder="Contoh: Studio Kilat Photobox"
                            value={settings.boothName}
                            onChange={(e) =>
                              setSettings((prev) => ({
                                ...prev,
                                boothName: e.target.value,
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                saveSettings(settings);
                              }
                            }}
                            onBlur={() => saveSettings(settings)}
                          />
                          <span className="admin-panel-desc">
                            Maksimal 80 karakter. Jika dikosongkan akan kembali
                            ke &ldquo;Photobox&rdquo;.
                          </span>
                        </div>

                        <hr className="admin-divider" />

                        <div className="admin-field">
                          <span className="admin-label">Logo Photobox</span>
                          <div className="admin-logo-stage">
                            {settings.logoUrl ? (
                              <img
                                src={settings.logoUrl}
                                alt="Logo Photobox"
                                className="admin-logo-preview-img"
                              />
                            ) : (
                              <>
                                <IconImagePlus size={24} />
                                <span className="admin-panel-desc">
                                  Belum ada logo kustom
                                </span>
                              </>
                            )}
                          </div>

                          <div
                            className="admin-actions-row"
                            style={{ marginTop: 6 }}
                          >
                            <label className="admin-btn-secondary">
                              <IconUpload size={15} />
                              <span>
                                {settings.logoUrl
                                  ? "Ganti Logo"
                                  : "Unggah Logo"}
                              </span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                                style={{ display: "none" }}
                                onChange={handleUploadLogo}
                              />
                            </label>
                            {settings.logoUrl && (
                              <button
                                type="button"
                                className="admin-btn-danger"
                                disabled={savingSettings}
                                onClick={handleRemoveLogo}
                              >
                                <IconTrash size={14} />
                                <span>Hapus Logo</span>
                              </button>
                            )}
                          </div>
                          <span className="admin-panel-desc">
                            Disarankan PNG atau SVG berlatar transparan agar
                            menyatu rapi dengan layar gelap bilik foto.
                          </span>
                        </div>
                      </div>

                      {/* Kolom Kanan: Live Preview Idle Page */}
                      <div className="admin-panel">
                        <div className="admin-panel-head">
                          <div>
                            <h2 className="admin-panel-title">
                              Pratinjau Idle Page
                            </h2>
                            <p className="admin-panel-desc">
                              Tampilan langsung logo dan nama pada layar utama
                              tamu.
                            </p>
                          </div>
                        </div>

                        <div className="admin-idle-preview">
                          <div className="admin-idle-preview-bar">
                            {settings.logoUrl && (
                              <img
                                src={settings.logoUrl}
                                alt="Pratinjau logo"
                                className="admin-idle-preview-logo"
                              />
                            )}
                            <span className="admin-idle-preview-name">
                              {settings.boothName?.trim() || "Photobox"}
                            </span>
                          </div>

                          <div className="admin-idle-preview-hero">
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: 8,
                                flex: 1,
                              }}
                            >
                              <div
                                style={{
                                  fontFamily: "var(--font-display)",
                                  fontSize: 22,
                                  fontWeight: 700,
                                  lineHeight: 1.1,
                                  letterSpacing: "-0.025em",
                                  color: "#F7F8FA",
                                }}
                              >
                                Siap gaya di depan kamera?
                              </div>
                              <div
                                style={{
                                  fontSize: 12,
                                  color: "#9AA3BA",
                                  lineHeight: 1.5,
                                }}
                              >
                                Pilih strip favoritmu, jepret pose terbaik, lalu
                                cetak atau unduh lewat QR.
                              </div>
                              <div
                                style={{
                                  marginTop: 6,
                                  display: "inline-flex",
                                  alignSelf: "flex-start",
                                  padding: "7px 14px",
                                  borderRadius: 8,
                                  background: "#FFCA3A",
                                  color: "#13151F",
                                  fontSize: 12,
                                  fontWeight: 700,
                                }}
                              >
                                Mulai foto
                              </div>
                            </div>

                            <div className="admin-idle-preview-strip">
                              <div
                                className="admin-idle-preview-frame"
                                style={{ background: "#FFCA3A" }}
                              />
                              <div
                                className="admin-idle-preview-frame"
                                style={{ background: "#FF5D8F" }}
                              />
                              <div
                                className="admin-idle-preview-frame"
                                style={{ background: "#1C2030" }}
                              />
                              <div className="admin-idle-preview-strip-foot">
                                <span
                                  style={{
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {settings.boothName?.trim() || "Photobox"}
                                </span>
                                <span
                                  className="tabular-nums"
                                  style={{ color: "#5A627A" }}
                                >
                                  01
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* MODAL KONFIRMASI PULIHKAN BAWAAN                             */}
      {/* ============================================================ */}
      {resetConfirm && (
        <div
          className="admin-modal-backdrop"
          onClick={() => !resetting && setResetConfirm(null)}
        >
          <div
            className="admin-modal admin-modal-sm"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Pulihkan Template Bawaan"
          >
            <div className="admin-modal-head">
              <div>
                <h2 className="admin-panel-title">Pulihkan Template Bawaan</h2>
                <p className="admin-panel-desc">
                  Muat ulang daftar {resetConfirm.label} default dari sistem.
                </p>
              </div>
              <button
                type="button"
                className="admin-btn-icon"
                disabled={resetting}
                onClick={() => setResetConfirm(null)}
                aria-label="Tutup dialog"
              >
                <IconClose size={14} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p style={{ margin: 0, fontSize: 14, color: "#C7CEE0" }}>
                Perubahan kustom pada {resetConfirm.label} saat ini akan
                digantikan oleh konfigurasi bawaan. Lanjutkan?
              </p>
            </div>
            <div className="admin-modal-foot">
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={resetting}
                onClick={() => setResetConfirm(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={resetting}
                onClick={confirmResetDefaults}
              >
                <IconRotateCcw size={15} />
                <span>{resetting ? "Memulihkan…" : "Pulihkan Bawaan"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL KONFIRMASI RESET STATISTIK FRAME                       */}
      {/* ============================================================ */}
      {resetFrameStatsConfirm && (
        <div
          className="admin-modal-backdrop"
          onClick={() =>
            !resettingFrameStats && setResetFrameStatsConfirm(false)
          }
        >
          <div
            className="admin-modal"
            style={{ maxWidth: 440 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Reset Statistik Frame"
          >
            <div className="admin-modal-head">
              <div>
                <h2 className="admin-panel-title">Reset Statistik Frame</h2>
                <p className="admin-panel-desc">
                  Hapus seluruh riwayat jumlah penggunaan frame.
                </p>
              </div>
              <button
                type="button"
                className="admin-btn-icon"
                disabled={resettingFrameStats}
                onClick={() => setResetFrameStatsConfirm(false)}
                aria-label="Tutup dialog"
              >
                <IconClose size={14} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p style={{ margin: 0, fontSize: 14, color: "#C7CEE0" }}>
                Semua hitungan penggunaan frame (hari ini, bulan ini, dan total)
                akan dikembalikan ke 0. Desain frame tidak akan terhapus.
                Lanjutkan?
              </p>
            </div>
            <div className="admin-modal-foot">
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={resettingFrameStats}
                onClick={() => setResetFrameStatsConfirm(false)}
              >
                Batal
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={resettingFrameStats}
                onClick={handleResetFrameStats}
              >
                <IconRotateCcw size={15} />
                <span>
                  {resettingFrameStats ? "Mereset…" : "Reset Statistik"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL KONFIRMASI IMPOR PRESET JSON (TIMPA / DUPLIKAT)        */}
      {/* ============================================================ */}
      {importModal && (
        <div
          className="admin-modal-backdrop"
          onClick={() => !importModal.applying && setImportModal(null)}
        >
          <div
            className="admin-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Impor Preset JSON"
          >
            <div className="admin-modal-head">
              <div>
                <h2 className="admin-panel-title">Impor Preset JSON</h2>
                <p className="admin-panel-desc">
                  File:{" "}
                  <code className="admin-code">{importModal.fileName}</code>
                </p>
              </div>
              <button
                type="button"
                className="admin-btn-icon"
                disabled={importModal.applying}
                onClick={() => setImportModal(null)}
                aria-label="Tutup dialog"
              >
                <IconClose size={14} />
              </button>
            </div>

            <div className="admin-modal-body">
              {importModal.error && (
                <div className="admin-result-block is-fail">
                  <span className="admin-status-line admin-status-error">
                    <IconAlert size={15} />
                    <span>{importModal.error}</span>
                  </span>
                </div>
              )}

              {(() => {
                const totalConflicts = PRESET_CATEGORIES.reduce((sum, cat) => {
                  const info = importModal.analysis[cat.key];
                  if (!importModal.selected[cat.key] || !info?.present)
                    return sum;
                  return sum + info.conflicts.length;
                }, 0);

                if (totalConflicts <= 0) return null;

                return (
                  <div className="admin-conflict-notice">
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <div
                        style={{
                          fontSize: 13.5,
                          fontWeight: 700,
                          color: "#FCD34D",
                        }}
                      >
                        Ditemukan{" "}
                        <span className="tabular-nums">{totalConflicts}</span>{" "}
                        item yang sama dengan data saat ini
                      </div>
                      <p className="admin-panel-desc" style={{ marginTop: 3 }}>
                        Pilih Timpa untuk mengganti item lama, atau Duplikat
                        untuk menambahkan sebagai salinan baru.
                      </p>
                    </div>
                    <div className="admin-actions-row">
                      <button
                        type="button"
                        className="admin-btn-secondary admin-btn-sm"
                        onClick={() => setAllImportConflictModes("overwrite")}
                      >
                        Timpa Semua
                      </button>
                      <button
                        type="button"
                        className="admin-btn-secondary admin-btn-sm"
                        onClick={() => setAllImportConflictModes("duplicate")}
                      >
                        Duplikat Semua
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div>
                {PRESET_CATEGORIES.map((cat) => {
                  const info = importModal.analysis[cat.key];
                  if (!info?.present) return null;

                  const isChecked = Boolean(importModal.selected[cat.key]);
                  const mode = importModal.modes[cat.key] || "overwrite";
                  const conflictCount = info.conflicts.length;
                  const previewNames = info.conflicts
                    .slice(0, 5)
                    .map((c) => c.incoming.name || c.existingMatch.name);
                  const moreCount = Math.max(
                    0,
                    conflictCount - previewNames.length
                  );

                  return (
                    <div
                      key={cat.key}
                      className="admin-import-row"
                      style={{ opacity: isChecked ? 1 : 0.5 }}
                    >
                      <label
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 12,
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={importModal.applying}
                          onChange={() => toggleImportCategory(cat.key)}
                          style={{
                            width: 17,
                            height: 17,
                            marginTop: 2,
                            accentColor: "#FFCA3A",
                            cursor: "pointer",
                          }}
                        />
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "baseline",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <span
                              style={{
                                fontSize: 14.5,
                                fontWeight: 700,
                                color: "#F3F5FA",
                              }}
                            >
                              {cat.label}
                            </span>
                            <span className="admin-panel-desc tabular-nums">
                              {info.total} {cat.singular}
                            </span>
                          </div>
                          <div
                            style={{
                              display: "flex",
                              gap: 8,
                              fontSize: 12.5,
                              marginTop: 2,
                              color: "#8E97B0",
                            }}
                          >
                            <span className="tabular-nums">
                              {info.newCount} baru
                            </span>
                            <span>·</span>
                            <span
                              className={
                                conflictCount > 0
                                  ? "admin-status-warn"
                                  : "admin-status-ok"
                              }
                              style={{ fontWeight: 600 }}
                            >
                              {conflictCount > 0
                                ? `${conflictCount} sudah ada`
                                : "Tidak ada bentrok"}
                            </span>
                          </div>
                        </div>
                      </label>

                      {isChecked && conflictCount > 0 && (
                        <div
                          style={{
                            paddingLeft: 29,
                            display: "flex",
                            flexDirection: "column",
                            gap: 10,
                          }}
                        >
                          <div className="admin-panel-desc">
                            Item sama:{" "}
                            <strong style={{ color: "#E2E8F0" }}>
                              {previewNames.join(", ")}
                            </strong>
                            {moreCount > 0 ? ` +${moreCount} lainnya` : ""}
                          </div>

                          <div className="admin-choice-grid">
                            <button
                              type="button"
                              disabled={importModal.applying}
                              onClick={() =>
                                setImportCategoryMode(cat.key, "overwrite")
                              }
                              className={`admin-choice-card ${
                                mode === "overwrite" ? "is-active" : ""
                              }`}
                            >
                              <span className="admin-choice-title">
                                Timpa (Overwrite)
                              </span>
                              <span className="admin-choice-desc">
                                Ganti {cat.singular} yang sama dengan versi dari
                                JSON
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={importModal.applying}
                              onClick={() =>
                                setImportCategoryMode(cat.key, "duplicate")
                              }
                              className={`admin-choice-card ${
                                mode === "duplicate" ? "is-active" : ""
                              }`}
                            >
                              <span className="admin-choice-title">
                                Duplikat (Salinan)
                              </span>
                              <span className="admin-choice-desc">
                                Simpan versi lama, tambahkan sebagai salinan
                                baru
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="admin-modal-foot">
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={importModal.applying}
                onClick={() => setImportModal(null)}
              >
                Batal
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                disabled={
                  importModal.applying ||
                  !PRESET_CATEGORIES.some(
                    (c) =>
                      importModal.selected[c.key] &&
                      importModal.analysis[c.key]?.present
                  )
                }
                onClick={handleApplyPresetImport}
              >
                <IconUpload size={15} />
                <span>
                  {importModal.applying ? "Mengimpor…" : "Terapkan Impor"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Buat Grup Frame Baru */}
      {createGroupModal && (
        <div
          className="admin-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-group-modal-title"
          onClick={() => {
            if (!createGroupModal.saving) setCreateGroupModal(null);
          }}
        >
          <form
            className="admin-modal"
            style={{ maxWidth: 460 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitCreateGroup}
          >
            <div className="admin-modal-head">
              <div>
                <h2
                  id="create-group-modal-title"
                  className="admin-modal-title"
                >
                  Buat Grup Frame Baru
                </h2>
                <p className="admin-panel-desc" style={{ marginTop: 4 }}>
                  Kelompokkan frame agar tamu mudah memilih jumlah atau gaya
                  foto.
                </p>
              </div>
              <button
                type="button"
                className="admin-btn-icon"
                disabled={createGroupModal.saving}
                onClick={() => setCreateGroupModal(null)}
                aria-label="Tutup dialog"
              >
                <IconClose size={16} />
              </button>
            </div>

            <div
              className="admin-modal-body"
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div className="admin-field">
                <label htmlFor="new-group-name" className="admin-label">
                  Nama Grup
                </label>
                <input
                  id="new-group-name"
                  className="admin-input"
                  maxLength={80}
                  autoFocus
                  required
                  placeholder="Misal: 2 Foto, 3 Foto, 4 Foto, Wedding"
                  value={createGroupModal.name}
                  onChange={(e) =>
                    setCreateGroupModal((prev) =>
                      prev ? { ...prev, name: e.target.value } : prev
                    )
                  }
                />
              </div>

              <div className="admin-field">
                <label htmlFor="new-group-desc" className="admin-label">
                  Deskripsi Singkat (opsional)
                </label>
                <input
                  id="new-group-desc"
                  className="admin-input"
                  maxLength={160}
                  placeholder="Misal: Pilihan strip 3 pose vertikal"
                  value={createGroupModal.description}
                  onChange={(e) =>
                    setCreateGroupModal((prev) =>
                      prev ? { ...prev, description: e.target.value } : prev
                    )
                  }
                />
              </div>

              <div className="admin-field">
                <span className="admin-label">Thumbnail Kartu (opsional)</span>
                <div
                  className="admin-group-thumb-stage"
                  style={{ borderRadius: 10, border: "1px solid #262C3F" }}
                >
                  {createGroupModal.thumbnailUrl ? (
                    <img
                      src={createGroupModal.thumbnailUrl}
                      alt="Pratinjau thumbnail grup"
                      referrerPolicy="no-referrer"
                      className="admin-group-thumb-img"
                    />
                  ) : (
                    <div className="admin-group-thumb-empty">
                      <IconImagePlus size={20} />
                      <span>
                        Jika kosong, kartu otomatis memakai pratinjau frame
                      </span>
                    </div>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <label
                    className="admin-btn-secondary admin-btn-sm"
                    style={{ flex: 1 }}
                  >
                    <IconImagePlus size={14} />
                    <span>
                      {createGroupModal.thumbnailUrl
                        ? "Ganti Thumbnail"
                        : "Unggah Thumbnail"}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: "none" }}
                      onChange={handleCreateGroupThumbUpload}
                    />
                  </label>
                  {createGroupModal.thumbnailUrl && (
                    <button
                      type="button"
                      className="admin-btn-danger admin-btn-sm"
                      onClick={() =>
                        setCreateGroupModal((prev) =>
                          prev ? { ...prev, thumbnailUrl: null } : prev
                        )
                      }
                    >
                      <IconTrash size={14} />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="admin-modal-foot">
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={createGroupModal.saving}
                onClick={() => setCreateGroupModal(null)}
              >
                Batal
              </button>
              <button
                type="submit"
                className="admin-btn-primary"
                disabled={
                  createGroupModal.saving || !createGroupModal.name.trim()
                }
              >
                <IconCheck size={15} />
                <span>
                  {createGroupModal.saving ? "Menyimpan…" : "Simpan Grup"}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
