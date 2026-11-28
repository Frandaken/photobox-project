/**
 * logger.js (Frontend)
 * Verbose logger terstruktur untuk browser DevTools console.
 * Bisa di-toggle kapan saja lewat console: window.__PHOTOBOX_VERBOSE__ = false
 */

function isEnabled() {
  if (typeof window !== "undefined" && window.__PHOTOBOX_VERBOSE__ === false) {
    return false;
  }
  return true;
}

function timeTag() {
  const now = new Date();
  const pad = (n, len = 2) => String(n).padStart(len, "0");
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(
    now.getSeconds()
  )}.${pad(now.getMilliseconds(), 3)}`;
}

export function createLogger(scope) {
  const prefix = () => `[${timeTag()}] [Photobox:${scope}]`;

  return {
    debug(message, data) {
      if (!isEnabled()) return;
      if (data !== undefined) {
        console.debug(`${prefix()} ${message}`, data);
      } else {
        console.debug(`${prefix()} ${message}`);
      }
    },
    info(message, data) {
      if (!isEnabled()) return;
      if (data !== undefined) {
        console.info(`${prefix()} ${message}`, data);
      } else {
        console.info(`${prefix()} ${message}`);
      }
    },
    warn(message, data) {
      if (data !== undefined) {
        console.warn(`${prefix()} ${message}`, data);
      } else {
        console.warn(`${prefix()} ${message}`);
      }
    },
    error(message, data) {
      if (data !== undefined) {
        console.error(`${prefix()} ${message}`, data);
      } else {
        console.error(`${prefix()} ${message}`);
      }
    },
  };
}
