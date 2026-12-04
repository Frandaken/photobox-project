import fs from "fs/promises";
import path from "path";
import { logVerbose, logInfo, logWarn, logError } from "./logger.js";

// Cache direktori Nextcloud yang sudah dibuat agar menghindari MKCOL berulang
const createdNextcloudDirs = new Set();

/**
 * Sanitasi nama booth dari pengaturan admin agar aman untuk nama folder/file
 * di Nextcloud, NAS, Linux, maupun Windows/SMB, sambil mempertahankan spasi.
 */
export function sanitizeBoothName(name) {
  const cleaned = (typeof name === "string" ? name : "")
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, "")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .trim();
  return (cleaned || "Photobox").slice(0, 80);
}

/**
 * Encode setiap segmen path untuk URL WebDAV (aman untuk spasi, #, %, &, dll).
 */
function encodeWebDavPath(filePath) {
  return (filePath || "")
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * Format hierarki sesi sesuai spesifikasi:
 * PHOTOBOX/
 * ├── 2026/          # yyyy
 * │   ├── 04/        # mm
 * │   │   ├── 230426/ # ddmmyy
 * │   │   │   └── "[admin-booth-name]_230426_193326" # [boothName]_[ddmmyy]_[HHmmss]
 *
 * Menggunakan zona waktu UTC+07:00 (Asia/Jakarta / WIB) dan format 24 jam (00-23).
 */
export function getSessionPaths(date = new Date(), boothName = "Photobox") {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    hourCycle: "h23",
  }).formatToParts(date);

  const getPart = (type) => parts.find((p) => p.type === type)?.value || "";

  const yyyy = getPart("year");
  const mm = getPart("month");
  const dd = getPart("day");
  const yy = yyyy.slice(-2);
  const ddmmyy = `${dd}${mm}${yy}`;

  const rawHour = getPart("hour");
  const hh = rawHour === "24" ? "00" : rawHour;
  const min = getPart("minute");
  const ss = getPart("second");
  const hhmmss = `${hh}${min}${ss}`;

  const safeBoothName = sanitizeBoothName(boothName);
  const sessionName = `${safeBoothName}_${ddmmyy}_${hhmmss}`;
  const sessionDir = `PHOTOBOX/${yyyy}/${mm}/${ddmmyy}/${sessionName}`;
  const finalFileName = `${sessionName}.jpg`;
  const finalRelativePath = `${sessionDir}/${finalFileName}`;

  return {
    yyyy,
    mm,
    ddmmyy,
    hhmmss,
    boothName: safeBoothName,
    sessionName,
    sessionDir,
    finalFileName,
    finalRelativePath,
    getOriginalRelativePath: (index) => `${sessionDir}/${sessionName} - Original ${index}.jpg`,
  };
}

/**
 * Menggabungkan base folder dan relative path tanpa duplikasi folder "PHOTOBOX"
 */
export function resolveFullPath(baseFolder, relativePath) {
  const cleanBase = (baseFolder || "").replace(/^\/+|\/+$/g, "");
  const cleanRel = (relativePath || "").replace(/^\/+|\/+$/g, "");

  if (!cleanBase) return cleanRel;
  if (!cleanRel) return cleanBase;

  const baseParts = cleanBase.split("/");
  const relParts = cleanRel.split("/");
  if (baseParts[baseParts.length - 1].toUpperCase() === relParts[0].toUpperCase()) {
    return [...baseParts, ...relParts.slice(1)].join("/");
  }

  return `${cleanBase}/${cleanRel}`;
}

/**
 * Simpan ke direktori volume storage fail-safe.
 * Mengikuti formatting folder hierarki yang sama persis dengan spesifikasi Nextcloud:
 * [DATA_DIR]/YYYY/MM/DDMMYY/[boothName]_DDMMYY_HHMMSS/
 * ├── [boothName]_DDMMYY_HHMMSS.jpg
 * ├── [boothName]_DDMMYY_HHMMSS - Original 1.jpg
 * └── [boothName]_DDMMYY_HHMMSS - Original 2.jpg
 */
export async function saveToLocalDisk(buffer, remoteFilePath) {
  const startMs = Date.now();
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), "data"));
  let cleanRel = (remoteFilePath || "").replace(/^\/+/, "");

  // Jika remoteFilePath diawali dengan "PHOTOBOX/", hilangkan prefix PHOTOBOX/
  // karena volume mount di NAS sudah diarahkan ke folder /mnt/nas-pool/Share/PHOTOBOX
  // sehingga strukturnya langsung rapi: YYYY/MM/DDMMYY/[boothName]_DDMMYY_HHMMSS/
  if (cleanRel.toUpperCase().startsWith("PHOTOBOX/")) {
    cleanRel = cleanRel.substring("PHOTOBOX/".length);
  }

  const targetPath = path.resolve(dataDir, cleanRel);
  if (!targetPath.startsWith(dataDir + path.sep)) {
    throw new Error("Path penyimpanan tidak valid");
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, buffer);
  logInfo("VolumeStorage", "Saved photo to local volume", {
    targetPath,
    sizeKB: Math.round(buffer.length / 1024),
    durationMs: Date.now() - startMs,
  });
  return targetPath;
}

/**
 * Buat tautan berbagi publik (view-only) dari Nextcloud menggunakan OCS Share API
 * @param {string} targetPath path folder/file di Nextcloud (misal: "NAS/PHOTOBOX/2026/04/230426/SESI 230426 193326")
 * @returns {Promise<string|null>} URL public share (misal: "https://nextcloud.abipraya.id/s/xyz")
 */
export async function createNextcloudShareLink(targetPath) {
  const nextcloudUrl = process.env.NEXTCLOUD_URL;
  const username = process.env.NEXTCLOUD_USERNAME;
  const password = process.env.NEXTCLOUD_APP_PASSWORD;

  if (!nextcloudUrl || !username || !password || !targetPath) {
    return null;
  }

  const baseUrl = nextcloudUrl.replace(/\/+$/, "");
  const authHeader = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
  const normalizedPath = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;

  const shareApiUrl = `${baseUrl}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`;
  const startMs = Date.now();
  logVerbose("Nextcloud", "Creating public share link", { path: normalizedPath });

  try {
    const res = await fetch(shareApiUrl, {
      method: "POST",
      headers: {
        "OCS-APIRequest": "true",
        "Accept": "application/json",
        "Authorization": authHeader,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        path: normalizedPath,
        shareType: "3", // 3 = Public Link
        permissions: "1", // 1 = Read only / view only
      }).toString(),
    });

    const data = await res.json().catch(() => null);

    if (data?.ocs?.data?.url) {
      logInfo("Nextcloud", "Public share link created", {
        url: data.ocs.data.url,
        status: res.status,
        durationMs: Date.now() - startMs,
      });
      return data.ocs.data.url;
    }

    logVerbose("Nextcloud", "Share link POST did not return URL, querying existing shares", {
      status: res.status,
      ocsCode: data?.ocs?.meta?.statuscode,
      ocsMessage: data?.ocs?.meta?.message,
    });

    // Jika share link untuk path ini sudah dibuat sebelumnya, cari share yang ada
    const queryUrl = `${baseUrl}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json&path=${encodeURIComponent(normalizedPath)}`;
    const queryRes = await fetch(queryUrl, {
      headers: {
        "OCS-APIRequest": "true",
        "Accept": "application/json",
        "Authorization": authHeader,
      },
    });
    const queryData = await queryRes.json().catch(() => null);
    const shares = queryData?.ocs?.data;
    if (Array.isArray(shares) && shares.length > 0) {
      const publicShare = shares.find((s) => s.share_type === 3 || s.url) || shares[0];
      if (publicShare?.url) {
        logInfo("Nextcloud", "Reused existing public share link", {
          url: publicShare.url,
          durationMs: Date.now() - startMs,
        });
        return publicShare.url;
      }
    }

    logWarn("Nextcloud", "No share link available after query", {
      path: normalizedPath,
      queryStatus: queryRes.status,
    });
    return null;
  } catch (err) {
    logWarn("Nextcloud", "Failed to generate share link", {
      path: normalizedPath,
      error: err.message,
    });
    return null;
  }
}

/**
 * Pastikan seluruh hierarki folder di Nextcloud WebDAV sudah terbuat (MKCOL bertingkat).
 */
async function ensureNextcloudDirectory(dirPath) {
  const nextcloudUrl = process.env.NEXTCLOUD_URL;
  const username = process.env.NEXTCLOUD_USERNAME;
  const password = process.env.NEXTCLOUD_APP_PASSWORD;

  if (!nextcloudUrl || !username || !password || !dirPath) {
    return false;
  }

  const baseUrl = nextcloudUrl.replace(/\/+$/, "");
  const authHeader = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
  const parts = dirPath.split("/").filter(Boolean);
  let currentPath = "";

  for (const part of parts) {
    currentPath += (currentPath ? "/" : "") + part;
    if (!createdNextcloudDirs.has(currentPath)) {
      const mkcolUrl = `${baseUrl}/remote.php/dav/files/${encodeURIComponent(username)}/${encodeWebDavPath(currentPath)}`;
      try {
        const mkRes = await fetch(mkcolUrl, {
          method: "MKCOL",
          headers: { Authorization: authHeader },
        });
        logVerbose("Nextcloud", "WebDAV MKCOL directory", {
          dir: currentPath,
          status: mkRes.status,
        });
        if (mkRes.ok || mkRes.status === 201 || mkRes.status === 405) {
          createdNextcloudDirs.add(currentPath);
        }
      } catch (mkErr) {
        logWarn("Nextcloud", "WebDAV MKCOL request error", {
          dir: currentPath,
          error: mkErr?.message,
        });
      }
    }
  }
  return true;
}

/**
 * Buat folder sesi di Nextcloud & langsung hasilkan public share URL
 * sebelum foto akhir dikomposit (agar QR Code pada frame berisi URL Nextcloud asli).
 */
export async function prepareNextcloudSession(sessionInfo) {
  const nextcloudUrl = process.env.NEXTCLOUD_URL;
  const username = process.env.NEXTCLOUD_USERNAME;
  const password = process.env.NEXTCLOUD_APP_PASSWORD;
  const baseFolder = process.env.NEXTCLOUD_UPLOAD_FOLDER || "";

  if (!nextcloudUrl || !username || !password || !sessionInfo?.sessionDir) {
    return { configured: false, shareUrl: null };
  }

  const fullSessionDir = resolveFullPath(baseFolder, sessionInfo.sessionDir);
  await ensureNextcloudDirectory(fullSessionDir);
  const shareUrl = await createNextcloudShareLink(fullSessionDir);
  return { configured: true, shareUrl };
}

/**
 * Upload ke Nextcloud via WebDAV API (HTTP/HTTPS)
 * Otomatis membuat seluruh hierarki folder parent via MKCOL bertingkat
 */
export async function uploadToNextcloud(
  buffer,
  remoteFilePath,
  createShare = false,
  shareTargetPath = null,
  contentType = "image/jpeg"
) {
  const nextcloudUrl = process.env.NEXTCLOUD_URL;
  const username = process.env.NEXTCLOUD_USERNAME;
  const password = process.env.NEXTCLOUD_APP_PASSWORD;
  const baseFolder = process.env.NEXTCLOUD_UPLOAD_FOLDER || "";

  if (!nextcloudUrl || !username || !password) {
    return { success: false, shareUrl: null };
  }

  const startMs = Date.now();
  const baseUrl = nextcloudUrl.replace(/\/+$/, "");
  const authHeader = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");

  const fullPath = resolveFullPath(baseFolder, remoteFilePath);
  const parentDir = fullPath.includes("/") ? fullPath.substring(0, fullPath.lastIndexOf("/")) : "";

  logVerbose("Nextcloud", "Starting WebDAV upload", {
    fullPath,
    sizeKB: Math.round(buffer.length / 1024),
    createShare,
    contentType,
  });

  // Buat hierarki folder secara bertingkat (MKCOL) jika belum dicache
  if (parentDir) {
    await ensureNextcloudDirectory(parentDir);
  }

  const putUrl = `${baseUrl}/remote.php/dav/files/${encodeURIComponent(username)}/${encodeWebDavPath(fullPath)}`;

  const res = await fetch(putUrl, {
    method: "PUT",
    headers: {
      Authorization: authHeader,
      "Content-Type": contentType || "image/jpeg",
    },
    body: buffer,
  });

  if (!res.ok && res.status !== 201 && res.status !== 204) {
    const errorBody = await res.text().catch(() => "");
    logError("Nextcloud", "WebDAV PUT failed", {
      status: res.status,
      fullPath,
      durationMs: Date.now() - startMs,
      responsePreview: errorBody.slice(0, 200),
    });
    throw new Error(`Nextcloud WebDAV status ${res.status}: ${res.statusText || errorBody.slice(0, 100)}`);
  }

  logInfo("Nextcloud", "WebDAV PUT succeeded", {
    status: res.status,
    fullPath,
    sizeKB: Math.round(buffer.length / 1024),
    durationMs: Date.now() - startMs,
  });

  let shareUrl = null;
  if (createShare) {
    const pathToShare = shareTargetPath ? resolveFullPath(baseFolder, shareTargetPath) : fullPath;
    shareUrl = await createNextcloudShareLink(pathToShare);
  }

  return { success: true, shareUrl, fullPath };
}

/**
 * Cek status koneksi ke Nextcloud WebDAV
 */
export async function checkNextcloudConnection() {
  const nextcloudUrl = process.env.NEXTCLOUD_URL;
  const username = process.env.NEXTCLOUD_USERNAME;
  const password = process.env.NEXTCLOUD_APP_PASSWORD;

  if (!nextcloudUrl || !username || !password) {
    logVerbose("Nextcloud", "Connection check skipped: env not configured");
    return { configured: false };
  }

  const startMs = Date.now();
  const baseUrl = nextcloudUrl.replace(/\/+$/, "");
  const authHeader = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
  const checkUrl = `${baseUrl}/remote.php/dav/files/${encodeURIComponent(username)}/`;

  try {
    const res = await fetch(checkUrl, {
      method: "PROPFIND",
      headers: {
        Authorization: authHeader,
        Depth: "0",
      },
    });

    const connected = res.ok || res.status === 207;
    logInfo("Nextcloud", "Connection check completed", {
      connected,
      status: res.status,
      durationMs: Date.now() - startMs,
    });

    if (connected) {
      return { configured: true, connected: true, url: nextcloudUrl };
    }
    return { configured: true, connected: false, url: nextcloudUrl, detail: `Status ${res.status} ${res.statusText}` };
  } catch (err) {
    logWarn("Nextcloud", "Connection check failed", {
      error: err.message,
      durationMs: Date.now() - startMs,
    });
    return { configured: true, connected: false, url: nextcloudUrl, detail: err.message };
  }
}

/**
 * uploadPhoto (penyimpanan foto photobox):
 * 1. Simpan ke disk lokal fail-safe (data/uploads/...)
 * 2. Upload ke Nextcloud WebDAV dan buat share link jika diminta
 */
export async function uploadPhoto(buffer, remoteFilePath, createShare = false, shareTargetPath = null) {
  // 1. Selalu simpan lokal sebagai backup fail-safe
  await saveToLocalDisk(buffer, remoteFilePath);

  const results = {
    local: true,
    nextcloud: false,
    shareUrl: null,
    nextcloudError: null,
  };

  // 2. Upload ke Nextcloud jika konfigurasi tersedia
  if (process.env.NEXTCLOUD_URL) {
    try {
      const ncRes = await uploadToNextcloud(buffer, remoteFilePath, createShare, shareTargetPath);
      results.nextcloud = ncRes?.success || false;
      results.shareUrl = ncRes?.shareUrl || null;
    } catch (err) {
      logWarn("Nextcloud", "Upload failed, falling back to local volume only", {
        remoteFilePath,
        error: err.message,
      });
      results.nextcloudError = err.message;
    }
  } else {
    logVerbose("Nextcloud", "Skipping Nextcloud upload (NEXTCLOUD_URL not set)", {
      remoteFilePath,
    });
  }

  return results;
}

/**
 * Hapus satu file foto dari disk lokal fail-safe dengan verifikasi confinement direktori.
 */
export async function deleteFromLocalDisk(remoteFilePath) {
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), "data"));
  let cleanRel = (remoteFilePath || "").replace(/^\/+/, "");
  if (cleanRel.toUpperCase().startsWith("PHOTOBOX/")) {
    cleanRel = cleanRel.substring("PHOTOBOX/".length);
  }
  const targetPath = path.resolve(dataDir, cleanRel);
  if (!targetPath.startsWith(dataDir + path.sep)) {
    throw new Error("Path penghapusan tidak valid");
  }
  try {
    await fs.unlink(targetPath);
    logInfo("VolumeStorage", "Deleted photo from local volume", { targetPath });
    return true;
  } catch (err) {
    if (err?.code === "ENOENT") {
      return true;
    }
    throw err;
  }
}

/**
 * Hapus satu file foto dari Nextcloud via WebDAV DELETE.
 */
export async function deleteFromNextcloud(remoteFilePath) {
  const nextcloudUrl = process.env.NEXTCLOUD_URL;
  const username = process.env.NEXTCLOUD_USERNAME;
  const password = process.env.NEXTCLOUD_APP_PASSWORD;
  const baseFolder = process.env.NEXTCLOUD_UPLOAD_FOLDER || "";

  if (!nextcloudUrl || !username || !password || !remoteFilePath) {
    return { success: false };
  }

  const startMs = Date.now();
  const baseUrl = nextcloudUrl.replace(/\/+$/, "");
  const authHeader = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
  const fullPath = resolveFullPath(baseFolder, remoteFilePath);
  const deleteUrl = `${baseUrl}/remote.php/dav/files/${encodeURIComponent(username)}/${encodeWebDavPath(fullPath)}`;

  const res = await fetch(deleteUrl, {
    method: "DELETE",
    headers: { Authorization: authHeader },
  });

  if (res.ok || res.status === 204 || res.status === 404) {
    logInfo("Nextcloud", "WebDAV DELETE succeeded", {
      status: res.status,
      fullPath,
      durationMs: Date.now() - startMs,
    });
    return { success: true, fullPath };
  }

  const errorBody = await res.text().catch(() => "");
  logWarn("Nextcloud", "WebDAV DELETE failed", {
    status: res.status,
    fullPath,
    durationMs: Date.now() - startMs,
    responsePreview: errorBody.slice(0, 200),
  });
  throw new Error(`Nextcloud WebDAV DELETE status ${res.status}`);
}

/**
 * Hapus satu file foto dari penyimpanan lokal & Nextcloud secara bersamaan.
 */
export async function deletePhoto(remoteFilePath) {
  const results = {
    local: false,
    nextcloud: false,
    nextcloudError: null,
  };

  try {
    results.local = await deleteFromLocalDisk(remoteFilePath);
  } catch (err) {
    logWarn("VolumeStorage", "Failed deleting local photo", {
      remoteFilePath,
      error: err?.message,
    });
  }

  if (process.env.NEXTCLOUD_URL) {
    try {
      const ncRes = await deleteFromNextcloud(remoteFilePath);
      results.nextcloud = Boolean(ncRes?.success);
    } catch (err) {
      results.nextcloudError = err?.message || "Gagal menghapus dari Nextcloud";
    }
  }

  return results;
}

// Alias untuk kompatibilitas ke belakang
export const uploadToSmb = uploadPhoto;

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ping server Nextcloud (endpoint status.php + WebDAV auth PROPFIND)
 * Mengukur latensi jaringan (ms), versi server, dan status autentikasi WebDAV.
 */
export async function pingNextcloud() {
  const nextcloudUrl = (process.env.NEXTCLOUD_URL || "").trim();
  const username = (process.env.NEXTCLOUD_USERNAME || "").trim();
  const password = (process.env.NEXTCLOUD_APP_PASSWORD || "").trim();
  const checkedAt = new Date().toISOString();

  if (!nextcloudUrl) {
    return {
      configured: false,
      reachable: false,
      authenticated: false,
      latencyMs: null,
      webdavLatencyMs: null,
      httpStatus: null,
      webdavStatus: null,
      nextcloudVersion: null,
      maintenance: false,
      checkedAt,
      detail: "NEXTCLOUD_URL belum dikonfigurasi di environment server.",
    };
  }

  const baseUrl = nextcloudUrl.replace(/\/+$/, "");
  const statusUrl = `${baseUrl}/status.php`;

  let reachable = false;
  let httpStatus = null;
  let latencyMs = null;
  let nextcloudVersion = null;
  let maintenance = false;
  let pingError = null;

  const pingStart = Date.now();
  try {
    const statusRes = await fetchWithTimeout(statusUrl, { method: "GET" }, 8000);
    latencyMs = Date.now() - pingStart;
    httpStatus = statusRes.status;
    reachable = statusRes.status < 500;
    const statusJson = await statusRes.json().catch(() => null);
    if (statusJson && typeof statusJson === "object") {
      nextcloudVersion = statusJson.versionstring || statusJson.version || null;
      maintenance = Boolean(statusJson.maintenance);
    }
  } catch (err) {
    latencyMs = Date.now() - pingStart;
    pingError = err?.name === "AbortError" ? "Timeout (>8 detik)" : err?.message || "Gagal menjangkau server";
  }

  let authenticated = false;
  let webdavStatus = null;
  let webdavLatencyMs = null;
  let webdavError = null;

  const hasCredentials = Boolean(username && password);
  if (hasCredentials) {
    const authHeader = "Basic " + Buffer.from(`${username}:${password}`).toString("base64");
    const davUrl = `${baseUrl}/remote.php/dav/files/${encodeURIComponent(username)}/`;
    const davStart = Date.now();
    try {
      const davRes = await fetchWithTimeout(
        davUrl,
        {
          method: "PROPFIND",
          headers: { Authorization: authHeader, Depth: "0" },
        },
        8000
      );
      webdavLatencyMs = Date.now() - davStart;
      webdavStatus = davRes.status;
      authenticated = davRes.ok || davRes.status === 207;
      if (davRes.status < 500) reachable = true;
      if (!authenticated) {
        webdavError = `WebDAV HTTP ${davRes.status} ${davRes.statusText || ""}`.trim();
      }
    } catch (err) {
      webdavLatencyMs = Date.now() - davStart;
      webdavError = err?.name === "AbortError" ? "WebDAV timeout (>8 detik)" : err?.message || "WebDAV gagal";
    }
  } else {
    webdavError = "NEXTCLOUD_USERNAME atau NEXTCLOUD_APP_PASSWORD belum diisi.";
  }

  const detail = authenticated
    ? `Nextcloud merespons (${latencyMs} ms) & WebDAV terautentikasi (${webdavLatencyMs} ms).`
    : reachable
    ? `Server merespons (${latencyMs} ms), namun WebDAV belum terautentikasi: ${webdavError || "cek kredensial"}`
    : `Tidak dapat menjangkau server Nextcloud: ${pingError || webdavError || "koneksi gagal"}`;

  logInfo("Nextcloud", "Ping completed", {
    reachable,
    authenticated,
    latencyMs,
    webdavLatencyMs,
    httpStatus,
    webdavStatus,
    nextcloudVersion,
  });

  return {
    configured: true,
    hasCredentials,
    url: baseUrl,
    reachable,
    authenticated,
    latencyMs,
    webdavLatencyMs,
    httpStatus,
    webdavStatus,
    nextcloudVersion,
    maintenance,
    checkedAt,
    detail,
  };
}

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/**
 * Uji unggah gambar ke Penyimpanan Lokal, Nextcloud, atau keduanya sekaligus.
 * Menyimpan file uji ke subfolder terpisah "_test/" agar tidak tercampur sesi tamu.
 */
export async function testStorageUpload({
  buffer,
  mimeType = "image/png",
  target = "both",
}) {
  const safeMime = MIME_TO_EXT[mimeType] ? mimeType : "image/png";
  const ext = MIME_TO_EXT[safeMime] || "png";
  const sessionInfo = getSessionPaths(new Date());
  const fileName = `TEST_${sessionInfo.ddmmyy}_${sessionInfo.hhmmss}.${ext}`;
  const remoteTestPath = `PHOTOBOX/_test/${fileName}`;
  const sizeKB = Math.max(1, Math.round(buffer.length / 1024));
  const testedAt = new Date().toISOString();

  const shouldTestLocal = target === "both" || target === "local";
  const shouldTestNextcloud = target === "both" || target === "nextcloud";

  const localResult = { attempted: shouldTestLocal, ok: false };
  if (shouldTestLocal) {
    const startMs = Date.now();
    try {
      const savedPath = await saveToLocalDisk(buffer, remoteTestPath);
      localResult.ok = true;
      localResult.path = savedPath;
      localResult.durationMs = Date.now() - startMs;
    } catch (err) {
      localResult.ok = false;
      localResult.error = err?.message || "Gagal menulis ke penyimpanan lokal";
      localResult.durationMs = Date.now() - startMs;
    }
  }

  const nextcloudResult = {
    attempted: shouldTestNextcloud,
    configured: Boolean(
      process.env.NEXTCLOUD_URL &&
        process.env.NEXTCLOUD_USERNAME &&
        process.env.NEXTCLOUD_APP_PASSWORD
    ),
    ok: false,
  };

  if (shouldTestNextcloud) {
    const startMs = Date.now();
    if (!nextcloudResult.configured) {
      nextcloudResult.error = "Nextcloud belum dikonfigurasi (NEXTCLOUD_URL/USERNAME/APP_PASSWORD).";
      nextcloudResult.durationMs = 0;
    } else {
      try {
        const ncRes = await uploadToNextcloud(
          buffer,
          remoteTestPath,
          true,
          remoteTestPath,
          safeMime
        );
        nextcloudResult.ok = Boolean(ncRes?.success);
        nextcloudResult.fullPath = ncRes?.fullPath || remoteTestPath;
        nextcloudResult.shareUrl = ncRes?.shareUrl || null;
        nextcloudResult.durationMs = Date.now() - startMs;
      } catch (err) {
        nextcloudResult.ok = false;
        nextcloudResult.error = err?.message || "Gagal mengunggah ke Nextcloud WebDAV";
        nextcloudResult.durationMs = Date.now() - startMs;
      }
    }
  }

  logInfo("StorageTest", "Storage test upload completed", {
    target,
    fileName,
    sizeKB,
    localOk: localResult.ok,
    nextcloudOk: nextcloudResult.ok,
  });

  return {
    testedAt,
    target,
    fileName,
    sizeKB,
    mimeType: safeMime,
    local: localResult,
    nextcloud: nextcloudResult,
  };
}
