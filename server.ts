import "dotenv/config";
import express from "express";
import path from "path";
import {
  uploadPhoto,
  checkNextcloudConnection,
  getSessionPaths,
} from "./backend/smbUpload.js";
import {
  getLayouts,
  saveLayouts,
  getBackgrounds,
  saveBackgrounds,
  getStickers,
  saveStickers,
  resetDefaults,
} from "./backend/dataStore.js";
import { verifyPin, requireAdminAuth } from "./backend/adminAuth.js";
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

  // CORS & Preflight handling
  app.use((req, res, next) => {
    res.header("Access-Control-Allow-Origin", "*");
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

  app.post("/api/upload", async (req, res) => {
    const reqId = (req as any).reqId;
    const { finalImage, originalPhotos = [] } = req.body || {};

    if (!finalImage) {
      logWarn("Upload", "Rejected upload: missing finalImage", { reqId });
      return res.status(400).json({ error: "finalImage wajib diisi" });
    }

    const startMs = Date.now();
    // Kategorisasikan path berdasarkan hierarki: PHOTOBOX/YYYY/MM/DDMMYY/SESI DDMMYY HHMMSS
    const sessionInfo = getSessionPaths(new Date());
    const finalBuf = dataUrlToBuffer(finalImage);

    logInfo("Upload", "Starting session upload", {
      reqId,
      sessionName: sessionInfo.sessionName,
      sessionDir: sessionInfo.sessionDir,
      finalKB: Math.round(finalBuf.length / 1024),
      originalCount: originalPhotos.length,
    });

    try {
      const finalUploadResult = await uploadPhoto(
        finalBuf,
        sessionInfo.finalRelativePath,
        true,
        sessionInfo.sessionDir
      );

      if (originalPhotos.length > 0) {
        logVerbose("Upload", "Dispatching background uploads for original photos", {
          reqId,
          count: originalPhotos.length,
          sessionDir: sessionInfo.sessionDir,
        });
        Promise.all(
          originalPhotos.map((photo: string, i: number) =>
            uploadPhoto(
              dataUrlToBuffer(photo),
              sessionInfo.getOriginalRelativePath(i + 1),
              false
            )
          )
        )
          .then(() =>
            logVerbose("Upload", "All original photos uploaded", {
              reqId,
              count: originalPhotos.length,
              sessionName: sessionInfo.sessionName,
            })
          )
          .catch((err: any) =>
            logWarn("Upload", "Failed uploading one or more original photos", {
              reqId,
              error: err?.message,
            })
          );
      }

      logInfo("Upload", "Session upload completed", {
        reqId,
        sessionName: sessionInfo.sessionName,
        local: finalUploadResult.local,
        nextcloud: finalUploadResult.nextcloud,
        hasShareUrl: Boolean(finalUploadResult.shareUrl),
        durationMs: Date.now() - startMs,
      });

      return res.json({
        saved: true,
        sessionName: sessionInfo.sessionName,
        sessionDir: sessionInfo.sessionDir,
        storage: finalUploadResult,
        shareUrl: finalUploadResult.shareUrl || null,
        totalPhotos: 1 + originalPhotos.length,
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
      server: { middlewareMode: true },
      appType: "spa",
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
