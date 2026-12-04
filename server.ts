import "dotenv/config";
import crypto from "crypto";
import express from "express";
import path from "path";
import {
  uploadPhoto,
  deletePhoto,
  checkNextcloudConnection,
  getSessionPaths,
  prepareNextcloudSession,
  pingNextcloud,
  testStorageUpload,
} from "./backend/smbUpload.js";
import {
  getLayouts,
  saveLayouts,
  getFrameGroups,
  saveFrameGroups,
  getBackgrounds,
  saveBackgrounds,
  getStickers,
  saveStickers,
  getSettings,
  saveSettings,
  resetDefaults,
} from "./backend/dataStore.js";
import { verifyPin, requireAdminAuth } from "./backend/adminAuth.js";
import {
  isValidVisitorId,
  recordVisitorHeartbeat,
  recordVisitorLeave,
  getVisitorStats,
} from "./backend/visitorStats.js";
import {
  isValidFrameId,
  recordFrameUsage,
  getFrameStats,
  resetFrameStats,
} from "./backend/frameStats.js";
import {
  httpLoggerMiddleware,
  logVerbose,
  logInfo,
  logWarn,
  logError,
} from "./backend/logger.js";

async function startServer() {
  const app = express();

  // Allow larger payload for base64 image data
  app.use(express.json({ limit: "50mb" }));
  app.use(httpLoggerMiddleware);

  // CORS & Preflight handling (publik saja; endpoint /api/admin/* same-origin tanpa wildcard)
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api/admin/")) {
      res.header("Access-Control-Allow-Origin", "*");
    }
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
    if (req.method === "OPTIONS") {
      return res.sendStatus(200);
    }
    next();
  });

  function dataUrlToBuffer(dataUrl: string): Buffer {
    const base64 = dataUrl.split(",")[1];
    return Buffer.from(base64, "base64");
  }

  // ============================================================
  // Public Endpoints
  // ============================================================

  // Server-side registry for pre-created Nextcloud sessions (opaque token -> sessionInfo)
  const SESSION_TOKEN_REGEX = /^[a-f0-9]{32}$/;
  const PHOTO_ID_REGEX = /^[a-zA-Z0-9_-]{4,48}$/;
  const DATA_URL_IMAGE_REGEX = /^data:image\/(?:jpeg|jpg|png|webp);base64,/i;
  const PREPARED_SESSION_TTL_MS = 30 * 60 * 1000;
  const MAX_PREPARED_SESSIONS = 500;
  const MAX_PHOTOS_PER_SESSION = 60;
  const MAX_SINGLE_PHOTO_BYTES = 20 * 1024 * 1024;

  interface PreparedSessionEntry {
    sessionInfo: ReturnType<typeof getSessionPaths>;
    shareUrl: string | null;
    createdAt: number;
    lastActivityAt: number;
    nextOriginalIndex: number;
    photos: Map<string, { relativePath: string; index: number }>;
    deletedPhotoIds: Set<string>;
    frameUsageRecorded: boolean;
  }

  const preparedSessions = new Map<string, PreparedSessionEntry>();

  function prunePreparedSessions() {
    const now = Date.now();
    for (const [token, entry] of preparedSessions.entries()) {
      if (now - entry.lastActivityAt > PREPARED_SESSION_TTL_MS) {
        preparedSessions.delete(token);
      }
    }
    while (preparedSessions.size > MAX_PREPARED_SESSIONS) {
      const oldestKey = preparedSessions.keys().next().value;
      if (!oldestKey) break;
      preparedSessions.delete(oldestKey);
    }
  }

  app.post("/api/session/prepare", async (req, res) => {
    const reqId = (req as any).reqId;
    prunePreparedSessions();

    try {
      const settings = await getSettings().catch(() => ({ boothName: "Photobox" }));
      const sessionInfo = getSessionPaths(new Date(), settings?.boothName);
      const prepared = await prepareNextcloudSession(sessionInfo);
      const sessionToken = crypto.randomBytes(16).toString("hex");
      const now = Date.now();

      preparedSessions.set(sessionToken, {
        sessionInfo,
        shareUrl: prepared.shareUrl || null,
        createdAt: now,
        lastActivityAt: now,
        nextOriginalIndex: 1,
        photos: new Map(),
        deletedPhotoIds: new Set(),
        frameUsageRecorded: false,
      });

      logInfo("Upload", "Prepared Nextcloud session", {
        reqId,
        sessionName: sessionInfo.sessionName,
        hasShareUrl: Boolean(prepared.shareUrl),
      });

      return res.json({
        sessionToken,
        sessionName: sessionInfo.sessionName,
        shareUrl: prepared.shareUrl || null,
      });
    } catch (err: any) {
      logWarn("Upload", "Session prepare failed", {
        reqId,
        error: err?.message,
      });
      return res.status(502).json({
        error: "Tidak bisa menyiapkan tautan sesi Nextcloud",
      });
    }
  });

  app.post("/api/session/photo", async (req, res) => {
    const reqId = (req as any).reqId;
    const { sessionToken, photoId, photoDataUrl } = req.body || {};

    if (typeof sessionToken !== "string" || !SESSION_TOKEN_REGEX.test(sessionToken)) {
      return res.status(400).json({ error: "sessionToken tidak valid" });
    }
    if (typeof photoId !== "string" || !PHOTO_ID_REGEX.test(photoId)) {
      return res.status(400).json({ error: "photoId tidak valid" });
    }
    if (typeof photoDataUrl !== "string" || !DATA_URL_IMAGE_REGEX.test(photoDataUrl)) {
      return res.status(400).json({ error: "Format photoDataUrl tidak valid" });
    }

    prunePreparedSessions();
    const entry = preparedSessions.get(sessionToken);
    if (!entry) {
      return res.status(404).json({ error: "Sesi upload tidak ditemukan atau sudah kedaluwarsa" });
    }

    const buf = dataUrlToBuffer(photoDataUrl);
    if (!buf.length || buf.length > MAX_SINGLE_PHOTO_BYTES) {
      return res.status(400).json({ error: "Ukuran foto tidak valid (maksimal 20 MB)" });
    }

    if (entry.deletedPhotoIds.has(photoId)) {
      return res.json({ uploaded: false, deleted: true, photoId });
    }

    const existing = entry.photos.get(photoId);
    if (!existing && entry.photos.size >= MAX_PHOTOS_PER_SESSION) {
      return res.status(400).json({ error: "Batas maksimal foto per sesi tercapai" });
    }

    const assignedIndex = existing ? existing.index : entry.nextOriginalIndex++;
    const relativePath = existing
      ? existing.relativePath
      : entry.sessionInfo.getOriginalRelativePath(assignedIndex);
    entry.lastActivityAt = Date.now();

    try {
      const result = await uploadPhoto(buf, relativePath, false);
      if (entry.deletedPhotoIds.has(photoId)) {
        await deletePhoto(relativePath).catch(() => {});
        return res.json({ uploaded: false, deleted: true, photoId });
      }
      entry.photos.set(photoId, { relativePath, index: assignedIndex });
      entry.lastActivityAt = Date.now();

      logInfo("Upload", "Uploaded single session photo eagerly", {
        reqId,
        sessionName: entry.sessionInfo.sessionName,
        photoId,
        index: assignedIndex,
        local: result.local,
        nextcloud: result.nextcloud,
      });

      return res.json({
        uploaded: true,
        photoId,
        index: assignedIndex,
        local: result.local,
        nextcloud: result.nextcloud,
      });
    } catch (err: any) {
      logWarn("Upload", "Single session photo upload failed", {
        reqId,
        sessionName: entry.sessionInfo.sessionName,
        photoId,
        error: err?.message,
      });
      return res.status(502).json({
        error: "Gagal mengunggah foto sesi",
      });
    }
  });

  app.delete("/api/session/photo", async (req, res) => {
    const reqId = (req as any).reqId;
    const { sessionToken, photoId } = req.body || {};

    if (typeof sessionToken !== "string" || !SESSION_TOKEN_REGEX.test(sessionToken)) {
      return res.status(400).json({ error: "sessionToken tidak valid" });
    }
    if (typeof photoId !== "string" || !PHOTO_ID_REGEX.test(photoId)) {
      return res.status(400).json({ error: "photoId tidak valid" });
    }

    prunePreparedSessions();
    const entry = preparedSessions.get(sessionToken);
    if (!entry) {
      return res.json({ deleted: true, photoId, existed: false });
    }

    entry.deletedPhotoIds.add(photoId);
    const record = entry.photos.get(photoId);
    entry.lastActivityAt = Date.now();
    if (!record) {
      return res.json({ deleted: true, photoId, existed: false });
    }

    entry.photos.delete(photoId);

    try {
      const result = await deletePhoto(record.relativePath);
      logInfo("Upload", "Deleted session photo", {
        reqId,
        sessionName: entry.sessionInfo.sessionName,
        photoId,
        index: record.index,
        local: result.local,
        nextcloud: result.nextcloud,
      });
      return res.json({
        deleted: true,
        photoId,
        existed: true,
        local: result.local,
        nextcloud: result.nextcloud,
      });
    } catch (err: any) {
      logWarn("Upload", "Single session photo delete failed", {
        reqId,
        sessionName: entry.sessionInfo.sessionName,
        photoId,
        error: err?.message,
      });
      return res.status(502).json({
        error: "Gagal menghapus foto sesi",
      });
    }
  });

  app.post("/api/upload", async (req, res) => {
    const reqId = (req as any).reqId;
    const { finalImage, originalPhotos = [], sessionToken, layoutId } = req.body || {};

    if (typeof finalImage !== "string" || !DATA_URL_IMAGE_REGEX.test(finalImage)) {
      logWarn("Upload", "Rejected upload: missing or invalid finalImage", { reqId });
      return res.status(400).json({ error: "finalImage wajib berupa gambar valid" });
    }

    const startMs = Date.now();
    prunePreparedSessions();

    let sessionInfo: ReturnType<typeof getSessionPaths> | null = null;
    let preparedShareUrl: string | null = null;
    let activeEntry: PreparedSessionEntry | null = null;

    if (typeof sessionToken === "string" && SESSION_TOKEN_REGEX.test(sessionToken)) {
      const entry = preparedSessions.get(sessionToken);
      if (entry) {
        activeEntry = entry;
        sessionInfo = entry.sessionInfo;
        preparedShareUrl = entry.shareUrl;
        entry.lastActivityAt = Date.now();
      }
    }

    if (!sessionInfo) {
      const settings = await getSettings().catch(() => ({ boothName: "Photobox" }));
      sessionInfo = getSessionPaths(new Date(), settings?.boothName);
    }

    const finalBuf = dataUrlToBuffer(finalImage);
    if (!finalBuf.length || finalBuf.length > MAX_SINGLE_PHOTO_BYTES * 2) {
      return res.status(400).json({ error: "Ukuran gambar final tidak valid" });
    }

    const validFallbackOriginals = Array.isArray(originalPhotos)
      ? originalPhotos
          .filter((p: unknown): p is string => typeof p === "string" && DATA_URL_IMAGE_REGEX.test(p))
          .slice(0, MAX_PHOTOS_PER_SESSION)
      : [];
    const preUploadedCount = activeEntry ? activeEntry.photos.size : 0;

    logInfo("Upload", "Starting session final upload", {
      reqId,
      sessionName: sessionInfo.sessionName,
      sessionDir: sessionInfo.sessionDir,
      reusedPreparedSession: Boolean(activeEntry),
      finalKB: Math.round(finalBuf.length / 1024),
      preUploadedOriginals: preUploadedCount,
      fallbackOriginals: validFallbackOriginals.length,
    });

    try {
      const finalUploadResult = await uploadPhoto(
        finalBuf,
        sessionInfo.finalRelativePath,
        !preparedShareUrl,
        sessionInfo.sessionDir
      );
      const resolvedShareUrl = preparedShareUrl || finalUploadResult.shareUrl || null;
      if (activeEntry && resolvedShareUrl && !activeEntry.shareUrl) {
        activeEntry.shareUrl = resolvedShareUrl;
      }

      if (validFallbackOriginals.length > 0) {
        const startIdx = activeEntry ? activeEntry.nextOriginalIndex : 1;
        if (activeEntry) {
          activeEntry.nextOriginalIndex += validFallbackOriginals.length;
        }
        logVerbose("Upload", "Dispatching fallback background uploads for remaining originals", {
          reqId,
          count: validFallbackOriginals.length,
          sessionDir: sessionInfo.sessionDir,
        });
        Promise.all(
          validFallbackOriginals.map((photo: string, i: number) =>
            uploadPhoto(
              dataUrlToBuffer(photo),
              sessionInfo!.getOriginalRelativePath(startIdx + i),
              false
            )
          )
        )
          .then(() =>
            logVerbose("Upload", "All fallback original photos uploaded", {
              reqId,
              count: validFallbackOriginals.length,
              sessionName: sessionInfo!.sessionName,
            })
          )
          .catch((err: any) =>
            logWarn("Upload", "Failed uploading one or more fallback original photos", {
              reqId,
              error: err?.message,
            })
          );
      }

      if (isValidFrameId(layoutId) && !activeEntry?.frameUsageRecorded) {
        try {
          const allLayouts = await getLayouts();
          const matchedLayout = Array.isArray(allLayouts)
            ? allLayouts.find((item: any) => item && item.id === layoutId)
            : null;
          if (matchedLayout) {
            if (activeEntry) activeEntry.frameUsageRecorded = true;
            await recordFrameUsage({
              layoutId: matchedLayout.id,
              layoutName: matchedLayout.name,
            });
          }
        } catch (statsErr: any) {
          logWarn("FrameStats", "Failed recording frame usage", {
            reqId,
            layoutId,
            error: statsErr?.message,
          });
        }
      }

      logInfo("Upload", "Session upload completed", {
        reqId,
        sessionName: sessionInfo.sessionName,
        local: finalUploadResult.local,
        nextcloud: finalUploadResult.nextcloud,
        hasShareUrl: Boolean(resolvedShareUrl),
        durationMs: Date.now() - startMs,
      });

      return res.json({
        saved: true,
        sessionName: sessionInfo.sessionName,
        sessionDir: sessionInfo.sessionDir,
        storage: { ...finalUploadResult, shareUrl: resolvedShareUrl },
        shareUrl: resolvedShareUrl,
        totalPhotos: 1 + preUploadedCount + validFallbackOriginals.length,
      });
    } catch (err: any) {
      logError("Upload", "Session upload failed", {
        reqId,
        sessionName: sessionInfo.sessionName,
        durationMs: Date.now() - startMs,
        error: err?.message,
      });
      return res.status(502).json({
        error: "Tidak bisa menyimpan ke penyimpanan saat ini",
        detail: err?.message,
      });
    }
  });

  app.get("/api/layouts", async (_req, res) => {
    try {
      res.json(await getLayouts());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/frame-groups", async (_req, res) => {
    try {
      res.json(await getFrameGroups());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/backgrounds", async (_req, res) => {
    try {
      res.json(await getBackgrounds());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/stickers", async (_req, res) => {
    try {
      res.json(await getStickers());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/settings", async (_req, res) => {
    try {
      res.json(await getSettings());
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/visitors/heartbeat", async (req, res) => {
    const visitorId = req.body?.visitorId;
    if (!isValidVisitorId(visitorId)) {
      return res.status(400).json({ error: "visitorId tidak valid" });
    }
    try {
      await recordVisitorHeartbeat(visitorId);
      res.json({ ok: true });
    } catch (err: any) {
      logWarn("VisitorStats", "Heartbeat error", { error: err?.message });
      res.status(500).json({ error: "Gagal mencatat kunjungan" });
    }
  });

  app.post("/api/visitors/leave", (req, res) => {
    const visitorId = req.body?.visitorId;
    if (isValidVisitorId(visitorId)) {
      recordVisitorLeave(visitorId);
    }
    res.status(204).end();
  });

  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

  // ============================================================
  // Admin Endpoints
  // ============================================================

  app.post("/api/admin/login", (req, res) => {
    const { pin } = req.body;
    const token = verifyPin(pin);
    if (!token) {
      return res.status(401).json({ error: "PIN salah" });
    }
    res.json({ token });
  });

  app.get("/api/admin/status", requireAdminAuth, async (_req, res) => {
    const nextcloudResult = await checkNextcloudConnection();

    res.json({
      local: {
        active: true,
        directory: process.env.DATA_DIR || path.join(process.cwd(), "data"),
      },
      nextcloud: nextcloudResult,
    });
  });

  app.get("/api/admin/visitor-stats", requireAdminAuth, async (_req, res) => {
    try {
      const stats = await getVisitorStats();
      res.json(stats);
    } catch (err: any) {
      logError("Admin", "Failed loading visitor stats", { error: err?.message });
      res.status(500).json({ error: "Gagal memuat statistik pengunjung" });
    }
  });

  app.get("/api/admin/frame-stats", requireAdminAuth, async (_req, res) => {
    try {
      const layouts = await getLayouts().catch(() => []);
      const stats = await getFrameStats(layouts);
      res.json(stats);
    } catch (err: any) {
      logError("Admin", "Failed loading frame usage stats", { error: err?.message });
      res.status(500).json({ error: "Gagal memuat statistik penggunaan frame" });
    }
  });

  app.delete("/api/admin/frame-stats", requireAdminAuth, async (_req, res) => {
    try {
      await resetFrameStats();
      const layouts = await getLayouts().catch(() => []);
      const stats = await getFrameStats(layouts);
      logInfo("Admin", "Reset frame usage stats");
      res.json({ reset: true, stats });
    } catch (err: any) {
      logError("Admin", "Failed resetting frame usage stats", { error: err?.message });
      res.status(500).json({ error: "Gagal mengatur ulang statistik frame" });
    }
  });

  app.post("/api/admin/storage/ping", requireAdminAuth, async (_req, res) => {
    try {
      const result = await pingNextcloud();
      res.json(result);
    } catch (err: any) {
      logError("Admin", "Nextcloud ping failed", { error: err?.message });
      res.status(500).json({ error: err?.message || "Gagal ping Nextcloud" });
    }
  });

  app.post("/api/admin/storage/test-upload", requireAdminAuth, async (req, res) => {
    const { imageDataUrl, target = "both" } = req.body || {};
    const allowedTargets = new Set(["both", "local", "nextcloud"]);
    const safeTarget = allowedTargets.has(target) ? target : "both";

    // Fallback PNG 1x1 valid jika admin tidak memilih file kustom
    const FALLBACK_TEST_PNG = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );

    let buffer = FALLBACK_TEST_PNG;
    let mimeType = "image/png";

    if (imageDataUrl !== undefined && imageDataUrl !== null && imageDataUrl !== "") {
      if (typeof imageDataUrl !== "string") {
        return res.status(400).json({ error: "Format imageDataUrl tidak valid" });
      }
      const match = imageDataUrl.match(
        /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i
      );
      if (!match) {
        return res
          .status(400)
          .json({ error: "Hanya file gambar PNG, JPG, WebP, atau GIF yang didukung." });
      }
      mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
      buffer = Buffer.from(match[2], "base64");
      if (!buffer.length || buffer.length > 20 * 1024 * 1024) {
        return res
          .status(400)
          .json({ error: "Ukuran gambar uji harus antara 1 byte hingga 20 MB." });
      }
    }

    try {
      const result = await testStorageUpload({
        buffer,
        mimeType,
        target: safeTarget,
      });
      res.json(result);
    } catch (err: any) {
      logError("Admin", "Storage test upload failed", { error: err?.message });
      res.status(500).json({ error: err?.message || "Gagal melakukan uji upload" });
    }
  });

  app.put("/api/admin/layouts", requireAdminAuth, async (req, res) => {
    const layouts = req.body;
    if (!Array.isArray(layouts)) {
      logWarn("Admin", "PUT /api/admin/layouts invalid body type");
      return res.status(400).json({ error: "Body harus berupa array layout" });
    }
    await saveLayouts(layouts);
    logInfo("Admin", "Saved layouts", { count: layouts.length });
    res.json({ saved: true });
  });

  app.put("/api/admin/frame-groups", requireAdminAuth, async (req, res) => {
    const groups = req.body;
    if (!Array.isArray(groups)) {
      logWarn("Admin", "PUT /api/admin/frame-groups invalid body type");
      return res.status(400).json({ error: "Body harus berupa array grup frame" });
    }
    const saved = await saveFrameGroups(groups);
    logInfo("Admin", "Saved frame groups", { count: saved.length });
    res.json({ saved: true, frameGroups: saved });
  });

  app.put("/api/admin/backgrounds", requireAdminAuth, async (req, res) => {
    const backgrounds = req.body;
    if (!Array.isArray(backgrounds)) {
      logWarn("Admin", "PUT /api/admin/backgrounds invalid body type");
      return res.status(400).json({ error: "Body harus berupa array background" });
    }
    await saveBackgrounds(backgrounds);
    logInfo("Admin", "Saved backgrounds", { count: backgrounds.length });
    res.json({ saved: true });
  });

  app.put("/api/admin/stickers", requireAdminAuth, async (req, res) => {
    const stickers = req.body;
    if (!Array.isArray(stickers)) {
      logWarn("Admin", "PUT /api/admin/stickers invalid body type");
      return res.status(400).json({ error: "Body harus berupa array stiker" });
    }
    await saveStickers(stickers);
    logInfo("Admin", "Saved stickers", { count: stickers.length });
    res.json({ saved: true });
  });

  app.put("/api/admin/settings", requireAdminAuth, async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      logWarn("Admin", "PUT /api/admin/settings invalid body type");
      return res.status(400).json({ error: "Body harus berupa objek settings" });
    }
    const saved = await saveSettings(body);
    logInfo("Admin", "Saved booth settings", {
      boothName: saved.boothName,
      hasLogo: Boolean(saved.logoUrl),
      mode: saved.mode,
      maxPhotos: saved.maxPhotos,
    });
    res.json({ saved: true, settings: saved });
  });

  app.post("/api/admin/reset-defaults", requireAdminAuth, async (req, res) => {
    const { type = "all" } = req.body || {};
    logInfo("Admin", "Resetting defaults", { type });
    const result = await resetDefaults(type);
    res.json({ reset: true, ...result });
  });

  // Sajikan file foto volume storage secara statis jika dibutuhkan
  const dataDir = process.env.DATA_DIR || path.join(process.cwd(), "data");
  app.use("/uploads", express.static(dataDir));
  app.use("/uploads", express.static(path.join(dataDir, "uploads")));

  // ============================================================
  // Vite Integration / Static Assets
  // ============================================================

  const isProduction = process.env.NODE_ENV === "production";

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
      plugins: [
        {
          name: "disable-vite-client-ws",
          apply: "serve",
          transform(code, id) {
            if (id.replace(/\\/g, "/").endsWith("/vite/dist/client/client.mjs")) {
              return code
                .replace(
                  "transport.connect(createHMRHandler(handleMessage));",
                  "/* HMR WebSocket disabled in middleware mode */"
                )
                .replace(
                  "ws.send(JSON.stringify(data));",
                  "ws?.send(JSON.stringify(data));"
                )
                .replace(
                  'throw new Error("send was called before connect");',
                  "return;"
                )
                .replace(
                  'throw new Error("invoke was called before connect");',
                  "return;"
                );
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, "0.0.0.0", () => {
    logInfo("Server", `Photobox app running on http://0.0.0.0:${PORT}`, {
      mode: isProduction ? "production" : "development",
      dataDir,
      adminPinConfigured: Boolean((process.env.ADMIN_PIN || "").trim()),
      nextcloudConfigured: Boolean(
        process.env.NEXTCLOUD_URL &&
          process.env.NEXTCLOUD_USERNAME &&
          process.env.NEXTCLOUD_APP_PASSWORD
      ),
      verboseLogs: String(process.env.VERBOSE_LOGS || "true") !== "false",
    });
  });
}

startServer();
