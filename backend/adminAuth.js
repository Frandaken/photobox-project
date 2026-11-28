import crypto from "crypto";
import { logVerbose, logInfo, logWarn } from "./logger.js";

/**
 * adminAuth.js
 * Autentikasi sederhana berbasis PIN (dari env ADMIN_PIN) untuk Admin Panel.
 */

const activeTokens = new Set();
const TOKEN_TTL_MS = 1000 * 60 * 60 * 4; // 4 jam

function maskToken(token) {
  if (!token || token.length < 8) return "***";
  return `${token.slice(0, 6)}…`;
}

export function verifyPin(inputPin) {
  const envPin = (process.env.ADMIN_PIN || "").trim();
  const input = String(inputPin || "").trim();

  if (!input) {
    logWarn("Auth", "Admin login attempt rejected: empty PIN");
    return null;
  }

  // Jika ADMIN_PIN diatur di env, HANYA PIN tersebut yang diizinkan (blokir 1234 / 123456 dan lainnya)
  const mode = envPin ? "env" : "default-fallback";
  const isMatch = envPin ? input === envPin : input === "1234";

  if (!isMatch) {
    logWarn("Auth", "Admin login failed: PIN mismatch", {
      mode,
      inputLength: input.length,
    });
    return null;
  }

  const token = crypto.randomBytes(24).toString("hex");
  activeTokens.add(token);
  const timer = setTimeout(() => {
    activeTokens.delete(token);
    logVerbose("Auth", "Admin session token expired", {
      token: maskToken(token),
      activeSessions: activeTokens.size,
    });
  }, TOKEN_TTL_MS);
  if (timer.unref) timer.unref();

  logInfo("Auth", "Admin login succeeded", {
    mode,
    token: maskToken(token),
    activeSessions: activeTokens.size,
    ttlMinutes: Math.round(TOKEN_TTL_MS / 60000),
  });
  return token;
}

export function isValidToken(token) {
  return Boolean(token) && activeTokens.has(token);
}

/**
 * Express middleware: cek header "Authorization: Bearer <token>"
 */
export function requireAdminAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (!isValidToken(token)) {
    logWarn("Auth", "Unauthorized admin request blocked", {
      reqId: req.reqId,
      method: req.method,
      path: req.originalUrl || req.url,
      hasBearerHeader: Boolean(token),
    });
    return res.status(401).json({ error: "Tidak terautentikasi" });
  }

  logVerbose("Auth", "Admin token verified", {
    reqId: req.reqId,
    path: req.originalUrl || req.url,
    token: maskToken(token),
  });
  next();
}
