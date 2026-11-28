/**
 * compositor.js
 * Util untuk merender hasil gabungan Layout + Frame Overlay + Background + Foto ke canvas.
 * Dipakai bersama oleh:
 * - SelectBest (preview live frame saat memilih foto)
 * - StickerOverlay (preview live + penempatan stiker)
 * - DigitalCopy (render final digital resolution untuk export & print)
 * - AdminPanel (preview layout & slot saat mengedit frame)
 */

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

/**
 * Fungsi utama: render komposisi lengkap:
 * 1. Background (warna / gambar dasar)
 * 2. Foto-foto sesuai slot
 * 3. Frame Overlay (jika ada file frame PNG transparan di atas foto)
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} layout
 * @param {object} background
 * @param {string[]} photos - array foto dataURL
 * @param {object} options - { showPlaceholders: boolean }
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
