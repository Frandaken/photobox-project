/**
 * compositor.js
 * Util untuk merender hasil gabungan Layout + Frame Overlay + Background + Foto ke canvas.
 * Dipakai bersama oleh:
 * - SelectBest (preview live frame saat memilih foto)
 * - StickerOverlay (preview live + penempatan stiker)
 * - DigitalCopy (render final digital resolution untuk export & print)
 * - AdminPanel (preview layout & slot saat mengedit frame)
 */

import { getFontCssStack, resolveElementText } from "./layoutElements.js";

const QR_PREVIEW_SAMPLE_URL = "https://nextcloud.photobox/s/sample";

/**
 * Load satu dataURL/URL jadi HTMLImageElement secara asinkron.
 */
export function loadImage(src) {
  return new Promise((resolve, reject) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => {
      console.warn("Gagal memuat gambar:", src?.slice?.(0, 50));
      resolve(null);
    };
    img.src = src;
  });
}

/**
 * Menggambar gambar secara proporsional agar pas di area target (scale to fit).
 * - "cover" (default): memenuhi seluruh area frame secara proporsional tanpa distorsi (center-crop).
 * - "contain": memuat seluruh gambar utuh di dalam frame secara proporsional tanpa terpotong.
 * - "stretch": meregangkan gambar persis ke ukuran target.
 */
export function drawImageScaled(
  ctx,
  img,
  dx,
  dy,
  dWidth,
  dHeight,
  fitMode = "cover"
) {
  if (!img || !dWidth || !dHeight) return;

  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  if (!imgW || !imgH) return;

  if (fitMode === "stretch") {
    ctx.drawImage(img, dx, dy, dWidth, dHeight);
    return;
  }

  if (fitMode === "contain") {
    const scale = Math.min(dWidth / imgW, dHeight / imgH);
    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const offsetX = dx + (dWidth - drawW) / 2;
    const offsetY = dy + (dHeight - drawH) / 2;
    ctx.drawImage(img, 0, 0, imgW, imgH, offsetX, offsetY, drawW, drawH);
    return;
  }

  // Default: "cover" (isi penuh frame secara proporsional, crop terpusat)
  const targetRatio = dWidth / dHeight;
  const imgRatio = imgW / imgH;

  let sx = 0;
  let sy = 0;
  let sWidth = imgW;
  let sHeight = imgH;

  if (imgRatio > targetRatio) {
    // Gambar lebih lebar dari target frame -> crop kiri-kanan secara simetris
    sHeight = imgH;
    sWidth = sHeight * targetRatio;
    sx = (imgW - sWidth) / 2;
  } else {
    // Gambar lebih tinggi dari target frame -> crop atas-bawah secara simetris
    sWidth = imgW;
    sHeight = sWidth / targetRatio;
    sy = (imgH - sHeight) / 2;
  }

  ctx.drawImage(img, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight);
}

/**
 * Mengoptimalkan file gambar yang diunggah agar tetap tajam untuk cetak
 * sekaligus ringan disimpan & dirender di tiap frame.
 */
export function prepareBackgroundImageFile(file, maxDimension = 2000) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type?.startsWith("image/")) {
      reject(new Error("File harus berupa gambar (PNG, JPG, WebP, atau SVG)."));
      return;
    }

    const baseName =
      file.name?.replace(/\.[^/.]+$/, "").trim().slice(0, 32) || "Latar Gambar";

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = () => {
      const rawDataUrl = reader.result;
      if (typeof rawDataUrl !== "string") {
        reject(new Error("Format file gambar tidak valid."));
        return;
      }

      // SVG tetap dipertahankan sebagai vektor tajam
      if (file.type === "image/svg+xml") {
        resolve({
          dataUrl: rawDataUrl,
          width: null,
          height: null,
          name: baseName,
        });
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error("Gambar tidak bisa dimuat."));
      img.onload = () => {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;

        if (!natW || !natH) {
          reject(new Error("Dimensi gambar tidak valid."));
          return;
        }

        const longest = Math.max(natW, natH);
        const shouldResize = longest > maxDimension;

        if (!shouldResize && rawDataUrl.length <= 2_500_000) {
          resolve({
            dataUrl: rawDataUrl,
            width: natW,
            height: natH,
            name: baseName,
          });
          return;
        }

        const scale = shouldResize ? maxDimension / longest : 1;
        const targetW = Math.max(1, Math.round(natW * scale));
        const targetH = Math.max(1, Math.round(natH * scale));

        const offscreen = document.createElement("canvas");
        offscreen.width = targetW;
        offscreen.height = targetH;
        const offCtx = offscreen.getContext("2d");
        offCtx.drawImage(img, 0, 0, targetW, targetH);

        const preserveAlpha =
          file.type === "image/png" || file.type === "image/webp";
        const outMime = preserveAlpha ? "image/png" : "image/jpeg";
        const outDataUrl = preserveAlpha
          ? offscreen.toDataURL(outMime)
          : offscreen.toDataURL(outMime, 0.9);

        resolve({
          dataUrl: outDataUrl,
          width: targetW,
          height: targetH,
          name: baseName,
        });
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Menggambar background sebagai lapisan dasar kanvas.
 * Warna dasar selalu digambar lebih dulu (untuk transparansi PNG / mode contain),
 * lalu gambar latar diskalakan proporsional agar pas di ukuran frame masing-masing.
 */
async function drawBackground(ctx, background, layout, canvasWidth, canvasHeight) {
  const skipBackground = Boolean(
    layout?.frameOverlayUrl && layout?.useBackground === false
  );

  if (skipBackground) {
    // Frame overlay penuh dipakai apa adanya (latar putih bersih di balik slot foto)
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
    return;
  }

  ctx.fillStyle = background?.thumbColor ?? "#FFFFFF";
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const bgImgUrl = background?.imageUrl || layout?.frameBackgroundUrl;
  const fitMode = background?.fitMode || "cover";

  if (bgImgUrl) {
    try {
      const bgImg = await loadImage(bgImgUrl);
      if (bgImg) {
        drawImageScaled(ctx, bgImg, 0, 0, canvasWidth, canvasHeight, fitMode);
      }
    } catch {
      // Tetap gunakan warna dasar fallback
    }
  }
}

/**
 * Menggambar satu foto ke dalam slot dengan strategi "cover"
 * (mengisi penuh area slot, crop bagian lebih, proporsional).
 */
export function drawPhotoInSlot(ctx, img, slot) {
  if (!img) return;

  const slotRatio = slot.width / slot.height;
  const imgRatio = img.width / img.height;

  let sx, sy, sWidth, sHeight;

  if (imgRatio > slotRatio) {
    // gambar lebih lebar dari slot -> crop kiri-kanan
    sHeight = img.height;
    sWidth = sHeight * slotRatio;
    sx = (img.width - sWidth) / 2;
    sy = 0;
  } else {
    // gambar lebih tinggi dari slot -> crop atas-bawah
    sWidth = img.width;
    sHeight = sWidth / slotRatio;
    sx = 0;
    sy = (img.height - sHeight) / 2;
  }

  ctx.save();
  // Jika slot memiliki radius sudut rounded
  if (slot.borderRadius) {
    ctx.beginPath();
    ctx.roundRect(slot.x, slot.y, slot.width, slot.height, slot.borderRadius);
    ctx.clip();
  }

  ctx.drawImage(
    img,
    sx,
    sy,
    sWidth,
    sHeight,
    slot.x,
    slot.y,
    slot.width,
    slot.height
  );
  ctx.restore();
}

/**
 * Menggambar placeholder untuk slot kosong saat preview (misal di SelectBest).
 */
function drawEmptySlotPlaceholder(ctx, slot, index) {
  ctx.save();
  ctx.fillStyle = "rgba(62, 124, 107, 0.08)";
  ctx.fillRect(slot.x, slot.y, slot.width, slot.height);

  ctx.strokeStyle = "#3E7C6B";
  ctx.lineWidth = Math.max(2, Math.round(slot.width * 0.006));
  ctx.setLineDash([8, 6]);
  ctx.strokeRect(slot.x, slot.y, slot.width, slot.height);

  const label = slot.label || `Foto ${index + 1}`;
  const fontSize = Math.max(16, Math.round(slot.width * 0.07));
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.fillStyle = "#3E7C6B";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, slot.x + slot.width / 2, slot.y + slot.height / 2);

  ctx.restore();
}

function measureTextWithTracking(ctx, text, letterSpacing) {
  if (!letterSpacing) return ctx.measureText(text).width;
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    total += ctx.measureText(text[i]).width;
    if (i < text.length - 1) total += letterSpacing;
  }
  return total;
}

function drawTextLineWithTracking(ctx, text, x, y, align, letterSpacing) {
  if (!letterSpacing) {
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    return;
  }
  const totalWidth = measureTextWithTracking(ctx, text, letterSpacing);
  let cursorX = x;
  if (align === "center") cursorX = x - totalWidth / 2;
  else if (align === "right") cursorX = x - totalWidth;

  ctx.textAlign = "left";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    ctx.fillText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + letterSpacing;
  }
}

function wrapTextLines(ctx, rawText, maxWidth, letterSpacing) {
  const paragraphs = String(rawText || "").split(/\r?\n/);
  const lines = [];
  const safeMaxW = Math.max(20, maxWidth);

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (
        !current ||
        measureTextWithTracking(ctx, candidate, letterSpacing) <= safeMaxW
      ) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawTextElement(ctx, el, options = {}) {
  const x = Number(el.x) || 0;
  const y = Number(el.y) || 0;
  const width = Math.max(40, Number(el.width) || 200);
  const height = Math.max(24, Number(el.height) || 60);
  const fontSize = Math.max(10, Number(el.fontSize) || 32);
  const fontWeight = el.fontWeight || "700";
  const fontStyle = el.fontStyle === "italic" ? "italic" : "normal";
  const fontStack = getFontCssStack(el.fontFamily);
  const align = ["left", "center", "right"].includes(el.textAlign)
    ? el.textAlign
    : "center";
  const color = el.color || "#13151F";
  const letterSpacing = Number(el.letterSpacing) || 0;
  const lineHeight = Math.max(0.9, Number(el.lineHeight) || 1.2);
  const radius = Math.max(0, Number(el.borderRadius) || 0);
  const textContent = resolveElementText(el.text, {
    boothName: options.boothName,
  });

  ctx.save();
  if (radius > 0 && ctx.roundRect) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, width, height);
    ctx.clip();
  }

  if (el.bgColor && el.bgColor.trim()) {
    ctx.fillStyle = el.bgColor.trim();
    ctx.fillRect(x, y, width, height);
  }

  if (textContent.trim()) {
    const padX = el.bgColor ? Math.round(fontSize * 0.35) : 4;
    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontStack}`;
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";

    const lines = wrapTextLines(
      ctx,
      textContent,
      Math.max(20, width - padX * 2),
      letterSpacing
    );
    const stepY = fontSize * lineHeight;
    const totalTextH = lines.length * stepY;
    let startY = y + height / 2 - totalTextH / 2 + stepY / 2;

    let anchorX = x + width / 2;
    if (align === "left") anchorX = x + padX;
    else if (align === "right") anchorX = x + width - padX;

    for (const line of lines) {
      drawTextLineWithTracking(ctx, line, anchorX, startY, align, letterSpacing);
      startY += stepY;
    }
  }

  ctx.restore();
}

async function drawQrCodeElement(ctx, el, options = {}) {
  const realUrl =
    typeof options.shareUrl === "string" && options.shareUrl.trim()
      ? options.shareUrl.trim()
      : null;
  const isPreview = Boolean(options.qrPreview || options.showPlaceholders);
  const urlToEncode = realUrl || (isPreview ? QR_PREVIEW_SAMPLE_URL : null);
  if (!urlToEncode) return;

  const x = Number(el.x) || 0;
  const y = Number(el.y) || 0;
  const rawW = Number(el.width) || 140;
  const rawH = Number(el.height) || rawW;
  const boxSize = Math.max(40, Math.round(Math.min(rawW, rawH)));
  const fgColor = el.fgColor || "#13151F";
  const bgColor = el.bgColor || "#FFFFFF";
  const transparentBg = Boolean(el.transparentBg);
  const padding = Math.max(0, Math.min(48, Number(el.padding) || 0));
  const radius = Math.max(0, Math.min(48, Number(el.borderRadius) || 0));

  try {
    const qrMod = await import("qrcode");
    const QRCode = qrMod.default || qrMod;

    const innerSize = Math.max(32, Math.round(boxSize - padding * 2));
    const qrCanvas = document.createElement("canvas");
    await QRCode.toCanvas(qrCanvas, urlToEncode, {
      width: Math.max(160, innerSize * 2),
      margin: 0,
      errorCorrectionLevel: "M",
      color: {
        dark: fgColor,
        light: transparentBg ? "#00000000" : bgColor,
      },
    });

    ctx.save();
    if (radius > 0 && ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, boxSize, boxSize, radius);
      ctx.clip();
    }

    if (!transparentBg) {
      ctx.fillStyle = bgColor;
      ctx.fillRect(x, y, boxSize, boxSize);
    }

    const drawX = x + (boxSize - innerSize) / 2;
    const drawY = y + (boxSize - innerSize) / 2;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qrCanvas, drawX, drawY, innerSize, innerSize);
    ctx.restore();
  } catch (err) {
    console.warn("Gagal merender QR code pada frame:", err);
  }
}

/**
 * Fungsi utama: render komposisi lengkap:
 * 1. Background (warna / gambar dasar)
 * 2. Foto-foto sesuai slot
 * 3. Frame Overlay (jika ada file frame PNG transparan di atas foto)
 * 4. Elemen tambahan layout (QR Code Nextcloud & Teks kustom)
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} layout
 * @param {object} background
 * @param {string[]} photos - array foto dataURL
 * @param {object} options - { showPlaceholders?: boolean, qrPreview?: boolean, shareUrl?: string|null }
 */
export async function renderComposition(
  canvas,
  layout,
  background,
  photos = [],
  options = {}
) {
  if (!canvas || !layout) return canvas;

  canvas.width = layout.canvasWidth || 1200;
  canvas.height = layout.canvasHeight || 1800;
  const ctx = canvas.getContext("2d");

  // 1. Lapisan Background
  await drawBackground(ctx, background, layout, canvas.width, canvas.height);

  // 2. Load foto dan gambar ke slot
  const validPhotos = photos || [];
  const loadedPhotos = await Promise.all(
    validPhotos.map((src) => (src ? loadImage(src) : Promise.resolve(null)))
  );

  (layout.slots || []).forEach((slot, i) => {
    const img = loadedPhotos[i];
    if (img) {
      drawPhotoInSlot(ctx, img, slot);
    } else if (options.showPlaceholders) {
      drawEmptySlotPlaceholder(ctx, slot, i);
    }
  });

  // 3. Lapisan Frame Overlay (PNG frame template di atas foto)
  if (layout.frameOverlayUrl) {
    try {
      const overlayImg = await loadImage(layout.frameOverlayUrl);
      if (overlayImg) {
        ctx.drawImage(overlayImg, 0, 0, canvas.width, canvas.height);
      }
    } catch (err) {
      console.warn("Gagal merender frame overlay:", err);
    }
  }

  // 4. Lapisan Elemen Tambahan Layout (Teks & QR Code Nextcloud)
  const elements = Array.isArray(layout.elements) ? layout.elements : [];
  if (elements.length > 0) {
    if (typeof document !== "undefined" && document.fonts) {
      const fontLoads = [];
      for (const el of elements) {
        if (el?.type === "text" && el.fontFamily && document.fonts.load) {
          const style = el.fontStyle === "italic" ? "italic" : "normal";
          const weight = el.fontWeight || "700";
          const size = Math.max(10, Number(el.fontSize) || 32);
          fontLoads.push(
            document.fonts
              .load(`${style} ${weight} ${size}px "${el.fontFamily}"`)
              .catch(() => {})
          );
        }
      }
      if (fontLoads.length) {
        await Promise.all(fontLoads);
      }
      if (document.fonts.ready) {
        await document.fonts.ready.catch(() => {});
      }
    }
    for (const el of elements) {
      if (!el || typeof el !== "object") continue;
      if (el.type === "text") {
        drawTextElement(ctx, el, options);
      } else if (el.type === "qrcode") {
        await drawQrCodeElement(ctx, el, options);
      }
    }
  }

  return canvas;
}

/**
 * Menggambar lapisan stiker di atas canvas
 */
export async function drawStickers(canvas, stickers = []) {
  if (!canvas || !stickers.length) return canvas;
  const ctx = canvas.getContext("2d");
  const images = await Promise.all(stickers.map((s) => loadImage(s.src)));

  stickers.forEach((sticker, i) => {
    const img = images[i];
    if (!img) return;

    // Hitung ukuran proporsional persis sama dengan yang ditampilkan di StickerOverlay
    const baseW = sticker.width || Math.round((canvas.width || 1200) * 0.22);
    const baseH =
      sticker.height ||
      (img.naturalHeight && img.naturalWidth
        ? (baseW * img.naturalHeight) / img.naturalWidth
        : baseW);

    const w = baseW * (sticker.scale || 1);
    const h = baseH * (sticker.scale || 1);

    ctx.save();
    ctx.translate(sticker.x, sticker.y);
    ctx.rotate(((sticker.rotation ?? 0) * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  });

  return canvas;
}

/**
 * Ekspor canvas jadi dataURL JPEG siap didownload/diupload.
 */
export function canvasToDataUrl(canvas, quality = 0.95) {
  return canvas.toDataURL("image/jpeg", quality);
}
