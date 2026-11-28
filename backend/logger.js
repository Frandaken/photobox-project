/**
 * logger.js (Backend)
 * Structured, timestamped verbose logger untuk server Photobox.
 * Aktif secara default; bisa dimatikan dengan VERBOSE_LOGS=false di .env.
 * Tidak pernah mencetak kredensial, PIN, atau raw base64 gambar.
 */

const isVerboseEnabled = () =>
  String(process.env.VERBOSE_LOGS || "true").toLowerCase() !== "false";

function timestamp() {
  return new Date().toISOString();
}

function formatMeta(meta) {
  if (meta === undefined || meta === null) return "";
  if (typeof meta === "string") return ` ${meta}`;
  try {
    return ` ${JSON.stringify(meta)}`;
  } catch {
    return "";
  }
}

export function logVerbose(scope, message, meta) {
  if (!isVerboseEnabled()) return;
  console.log(`[${timestamp()}] [DEBUG] [${scope}] ${message}${formatMeta(meta)}`);
}

export function logInfo(scope, message, meta) {
  console.log(`[${timestamp()}] [INFO]  [${scope}] ${message}${formatMeta(meta)}`);
}

export function logWarn(scope, message, meta) {
  console.warn(`[${timestamp()}] [WARN]  [${scope}] ${message}${formatMeta(meta)}`);
}

export function logError(scope, message, meta) {
  console.error(`[${timestamp()}] [ERROR] [${scope}] ${message}${formatMeta(meta)}`);
}

/**
 * Express middleware untuk mencatat seluruh request API & uploads beserta durasi dan status.
 */
let reqSeq = 0;

export function httpLoggerMiddleware(req, res, next) {
  const url = req.originalUrl || req.url || "";
  const isTracked =
    url.startsWith("/api/") ||
    url.startsWith("/uploads/") ||
    url === "/manifest.json" ||
    url === "/sw.js";

  if (!isTracked) {
    return next();
  }

  reqSeq = (reqSeq + 1) % 100000;
  const reqId = `req-${String(reqSeq).padStart(4, "0")}`;
  const startMs = Date.now();
  const contentLength = req.headers["content-length"]
    ? Number(req.headers["content-length"])
    : 0;
  const ip =
    req.headers["x-forwarded-for"] ||
    req.socket?.remoteAddress ||
    "unknown";

  req.reqId = reqId;

  logVerbose("HTTP", `--> ${req.method} ${url}`, {
    reqId,
    ip,
    contentBytes: contentLength || undefined,
    hasAuth: Boolean(req.headers.authorization),
  });

  res.on("finish", () => {
    const durationMs = Date.now() - startMs;
    const resBytes = res.getHeader("content-length");
    const levelFn =
      res.statusCode >= 500
        ? logError
        : res.statusCode >= 400
        ? logWarn
        : logVerbose;

    levelFn("HTTP", `<-- ${req.method} ${url} ${res.statusCode}`, {
      reqId,
      durationMs,
      responseBytes: resBytes ? Number(resBytes) : undefined,
    });
  });

  next();
}
