import { createLogger } from "./logger.js";

const log = createLogger("SessionUploader");

const PREPARE_ENDPOINT = "/api/session/prepare";
const SESSION_PHOTO_ENDPOINT = "/api/session/photo";

/**
 * Buat ID foto acak yang aman (sesuai pola PHOTO_ID_REGEX di server).
 */
export function createSessionPhotoId() {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return (
      "p_" +
      Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
    );
  }
  const fallback =
    Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  return `p_${fallback}`.slice(0, 24);
}

/**
 * Mengelola unggah foto jepretan secara otomatis di latar belakang (per-shot)
 * dan penghapusan instan dari Nextcloud + penyimpanan lokal bila foto dihapus.
 *
 * - Menyiapkan sesi Nextcloud satu kali (single-flight) sejak jepretan pertama.
 * - Menangani race condition: jika foto dihapus saat masih antre / sedang diunggah,
 *   file langsung dibatalkan atau segera dihapus begitu unggahan selesai.
 * - Di tahap akhir (DigitalCopy), hanya foto final yang perlu diunggah; foto mentah
 *   hanya dikirim sebagai fallback bila unggahan latar belakangnya sempat gagal.
 */
export function createSessionUploader() {
  let preparedData = null; // { sessionToken, sessionName, shareUrl }
  let preparePromise = null;
  let disposed = false;
  let finalUploaded = false;

  // Map<photoId, { id, dataUrl, status: 'queued'|'uploading'|'uploaded'|'failed'|'deleted', deleted: boolean }>
  const items = new Map();
  const inFlightPromises = new Set();

  function trackPromise(promise) {
    inFlightPromises.add(promise);
    promise.finally(() => {
      inFlightPromises.delete(promise);
    });
    return promise;
  }

  async function ensurePrepared() {
    if (preparedData?.sessionToken) {
      return preparedData;
    }
    if (preparePromise) {
      return preparePromise;
    }

    preparePromise = (async () => {
      try {
        const res = await fetch(PREPARE_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        if (!res.ok) {
          throw new Error(`Status prepare ${res.status}`);
        }
        const data = await res.json().catch(() => null);
        if (!data?.sessionToken) {
          throw new Error("Respons prepare sesi tidak memiliki sessionToken");
        }
        preparedData = {
          sessionToken: data.sessionToken,
          sessionName: data.sessionName || null,
          shareUrl: data.shareUrl || null,
        };
        log.info("Nextcloud session prepared", {
          sessionName: preparedData.sessionName,
          hasShareUrl: Boolean(preparedData.shareUrl),
        });
        return preparedData;
      } catch (err) {
        log.warn("Failed to prepare Nextcloud session", {
          error: err?.message,
        });
        preparePromise = null;
        return null;
      }
    })();

    return preparePromise;
  }

  async function sendDeleteRequest(sessionToken, photoId) {
    if (!sessionToken || !photoId) return;
    try {
      const res = await fetch(SESSION_PHOTO_ENDPOINT, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionToken, photoId }),
      });
      if (!res.ok) {
        log.warn("Failed deleting photo from Nextcloud", {
          photoId,
          status: res.status,
        });
      } else {
        log.info("Deleted photo from Nextcloud", { photoId });
      }
    } catch (err) {
      log.warn("Network error deleting photo from Nextcloud", {
        photoId,
        error: err?.message,
      });
    }
  }

  function enqueueUpload(photoId, dataUrl) {
    if (!photoId || typeof dataUrl !== "string" || disposed) return;

    const record = {
      id: photoId,
      dataUrl,
      status: "queued",
      deleted: false,
    };
    items.set(photoId, record);

    const task = (async () => {
      const session = await ensurePrepared();
      if (record.deleted || disposed) {
        record.status = "deleted";
        return;
      }
      if (!session?.sessionToken) {
        record.status = "failed";
        return;
      }

      record.status = "uploading";
      try {
        const res = await fetch(SESSION_PHOTO_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionToken: session.sessionToken,
            photoId,
            photoDataUrl: dataUrl,
          }),
        });

        if (!res.ok) {
          throw new Error(`Status upload foto ${res.status}`);
        }
        const data = await res.json().catch(() => null);
        if (!data?.uploaded) {
          if (data?.deleted) {
            record.status = "deleted";
            return;
          }
          throw new Error("Respons upload foto tidak valid");
        }

        // Jika foto keburu dihapus user saat upload masih berjalan, segera hapus di server
        if (record.deleted || disposed) {
          record.status = "deleted";
          await sendDeleteRequest(session.sessionToken, photoId);
          return;
        }

        record.status = "uploaded";
        log.info("Eagerly uploaded captured photo", {
          photoId,
          index: data.index,
          nextcloud: data.nextcloud,
        });
      } catch (err) {
        if (record.deleted || disposed) {
          record.status = "deleted";
          return;
        }
        record.status = "failed";
        log.warn("Eager photo upload failed (will retry at final upload)", {
          photoId,
          error: err?.message,
        });
      }
    })();

    trackPromise(task);
  }

  function enqueueDelete(photoId) {
    const record = items.get(photoId);
    if (!record || record.deleted) return;

    record.deleted = true;
    const prevStatus = record.status;

    if (prevStatus === "uploaded") {
      record.status = "deleted";
      const token = preparedData?.sessionToken;
      if (token) {
        trackPromise(sendDeleteRequest(token, photoId));
      }
    } else if (prevStatus === "queued" || prevStatus === "failed") {
      record.status = "deleted";
    }
    // Jika prevStatus === "uploading", handler penyelesaian enqueueUpload akan
    // langsung mengirim DELETE segera setelah unggahan selesai, dan kita juga
    // kirim DELETE segera agar server bisa menandai deletedPhotoIds lebih awal.
    if (prevStatus === "uploading") {
      const token = preparedData?.sessionToken;
      if (token) {
        trackPromise(sendDeleteRequest(token, photoId));
      }
    }
  }

  function deleteAllOriginals() {
    for (const [photoId, record] of items.entries()) {
      if (!record.deleted) {
        enqueueDelete(photoId);
      }
    }
  }

  function dispose({ deleteOriginals = false } = {}) {
    if (deleteOriginals) {
      deleteAllOriginals();
    }
    disposed = true;
  }

  async function waitForPendingUploads(timeoutMs = 8000) {
    if (inFlightPromises.size === 0) return;
    const pending = Array.from(inFlightPromises);
    await Promise.race([
      Promise.allSettled(pending),
      new Promise((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  function getPreparedInfo() {
    return preparedData;
  }

  /**
   * Kembalikan daftar dataUrl foto asli yang BELUM berhasil terunggah secara otomatis
   * (sebagai cadangan aman saat final upload). Normalnya array kosong [].
   */
  function getFallbackOriginals(activePhotoItems = []) {
    const fallbacks = [];
    for (const photo of activePhotoItems) {
      const id = typeof photo === "string" ? null : photo?.id;
      const dataUrl = typeof photo === "string" ? photo : photo?.dataUrl;
      if (!dataUrl) continue;
      if (!id) {
        fallbacks.push(dataUrl);
        continue;
      }
      const record = items.get(id);
      if (!record || record.status !== "uploaded") {
        fallbacks.push(dataUrl);
      }
    }
    return fallbacks;
  }

  function markFinalUploaded() {
    finalUploaded = true;
  }

  function isFinalUploaded() {
    return finalUploaded;
  }

  return {
    ensurePrepared,
    enqueueUpload,
    enqueueDelete,
    deleteAllOriginals,
    dispose,
    waitForPendingUploads,
    getPreparedInfo,
    getFallbackOriginals,
    markFinalUploaded,
    isFinalUploaded,
  };
}
