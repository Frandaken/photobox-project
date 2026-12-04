/**
 * presetIO.js
 * Utilitas ekspor & impor preset JSON Photobox (layout, background, sticker)
 * lengkap dengan deteksi bentrok (item sama) dan strategi resolusi:
 * - "overwrite" (Timpa item yang sudah ada)
 * - "duplicate" (Duplikat sebagai item baru dengan ID & nama unik)
 */

import { sanitizeLayoutElements } from "./layoutElements.js";

export const PRESET_CATEGORIES = [
  { key: "layouts", label: "Layout / Frame", singular: "layout" },
  { key: "backgrounds", label: "Background", singular: "background" },
  { key: "stickers", label: "Stiker", singular: "stiker" },
];

function normalizeName(name) {
  return String(name ?? "").trim().toLowerCase();
}

function makeTimestampTag(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/**
 * Susun payload preset JSON yang rapi & berversi.
 */
export function buildPresetPayload({ layouts, backgrounds, stickers, scope = "all" }) {
  const payload = {
    app: "photobox-preset",
    version: 1,
    scope,
    exportedAt: new Date().toISOString(),
  };

  if (Array.isArray(layouts)) payload.layouts = layouts;
  if (Array.isArray(backgrounds)) payload.backgrounds = backgrounds;
  if (Array.isArray(stickers)) payload.stickers = stickers;

  return payload;
}

/**
 * Unduh payload preset sebagai file .json di browser.
 */
export function downloadPresetJson(payload, scope = "all") {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const filename = `photobox-preset-${scope}-${makeTimestampTag()}.json`;

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}

function sanitizeLayout(item, idx) {
  if (!item || typeof item !== "object") return null;
  const slots = Array.isArray(item.slots)
    ? item.slots
        .filter((s) => s && typeof s === "object")
        .map((s, sIdx) => ({
          ...s,
          label: s.label || `Foto ${sIdx + 1}`,
          x: Number(s.x) || 0,
          y: Number(s.y) || 0,
          width: Math.max(10, Number(s.width) || 300),
          height: Math.max(10, Number(s.height) || 300),
        }))
    : [];

  if (!item.name && slots.length === 0) return null;

  return {
    ...item,
    id: String(item.id || `layout-import-${Date.now()}-${idx}`),
    name: String(item.name || `Frame Impor ${idx + 1}`).trim(),
    ...(typeof item.groupId === "string" && item.groupId.trim()
      ? { groupId: item.groupId.trim() }
      : {}),
    paperHint: item.paperHint ? String(item.paperHint) : "4R",
    canvasWidth: Math.max(100, Number(item.canvasWidth) || 1200),
    canvasHeight: Math.max(100, Number(item.canvasHeight) || 1800),
    requiredShots: Math.max(1, Number(item.requiredShots) || slots.length || 1),
    ...(typeof item.useBackground === "boolean"
      ? { useBackground: item.useBackground }
      : {}),
    slots,
    ...(Array.isArray(item.elements)
      ? { elements: sanitizeLayoutElements(item.elements) }
      : {}),
  };
}

function sanitizeBackground(item, idx) {
  if (!item || typeof item !== "object") return null;
  if (!item.thumbColor && !item.imageUrl) return null;

  const cleaned = {
    ...item,
    id: String(item.id || `bg-import-${Date.now()}-${idx}`),
    name: String(item.name || `Background Impor ${idx + 1}`).trim(),
    thumbColor: typeof item.thumbColor === "string" && item.thumbColor.trim()
      ? item.thumbColor.trim()
      : "#1C2030",
  };

  if (cleaned.imageUrl) {
    cleaned.fitMode = cleaned.fitMode === "contain" ? "contain" : "cover";
  }

  return cleaned;
}

function sanitizeSticker(item, idx) {
  if (!item || typeof item !== "object") return null;
  if (typeof item.src !== "string" || !item.src.trim()) return null;

  const width = Math.max(20, Number(item.width) || 200);
  const height = Math.max(20, Number(item.height) || 200);

  return {
    ...item,
    id: String(item.id || `sticker-import-${Date.now()}-${idx}`),
    name: String(item.name || `Stiker Impor ${idx + 1}`).trim(),
    src: item.src,
    width,
    height,
    aspectRatio: Number(item.aspectRatio) || width / height,
  };
}

/**
 * Parse & validasi teks JSON preset.
 * Mendukung preset gabungan (layouts, backgrounds, stickers) maupun preset satu kategori.
 */
export function parsePresetJsonText(jsonText) {
  if (!jsonText || !jsonText.trim()) {
    throw new Error("File JSON kosong.");
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Format JSON tidak valid. Pastikan file preset tidak rusak.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      "Struktur preset tidak dikenali. File harus berupa objek JSON yang berisi layouts, backgrounds, dan/atau stickers."
    );
  }

  const result = {
    layouts: Array.isArray(parsed.layouts)
      ? parsed.layouts.map(sanitizeLayout).filter(Boolean)
      : null,
    backgrounds: Array.isArray(parsed.backgrounds)
      ? parsed.backgrounds.map(sanitizeBackground).filter(Boolean)
      : null,
    stickers: Array.isArray(parsed.stickers)
      ? parsed.stickers.map(sanitizeSticker).filter(Boolean)
      : null,
    meta: {
      app: parsed.app || null,
      version: parsed.version || null,
      exportedAt: parsed.exportedAt || null,
      scope: parsed.scope || null,
    },
  };

  const hasAny =
    (result.layouts && result.layouts.length > 0) ||
    (result.backgrounds && result.backgrounds.length > 0) ||
    (result.stickers && result.stickers.length > 0);

  if (!hasAny) {
    throw new Error(
      "File JSON tidak berisi data layout, background, atau stiker yang valid."
    );
  }

  return result;
}

/**
 * Cari kecocokan item incoming terhadap daftar existing (berdasarkan ID atau Nama).
 */
function findMatchingIndex(list, incomingItem) {
  const idMatch = list.findIndex((x) => x.id === incomingItem.id);
  const normName = normalizeName(incomingItem.name);
  const nameMatch = normName
    ? list.findIndex((x) => normalizeName(x.name) === normName)
    : -1;

  if (idMatch !== -1 && nameMatch !== -1 && idMatch === nameMatch) {
    return { index: idMatch, matchedBy: "both" };
  }
  if (idMatch !== -1) {
    return { index: idMatch, matchedBy: "id" };
  }
  if (nameMatch !== -1) {
    return { index: nameMatch, matchedBy: "name" };
  }
  return { index: -1, matchedBy: null };
}

/**
 * Analisa bentrok (item yang sama) secara terpisah untuk layout, background, dan stiker.
 */
export function analyzePresetConflicts(existing, incoming) {
  const analysis = {};

  for (const { key } of PRESET_CATEGORIES) {
    const incomingList = incoming[key];
    const existingList = Array.isArray(existing[key]) ? existing[key] : [];

    if (!Array.isArray(incomingList) || incomingList.length === 0) {
      analysis[key] = {
        present: false,
        total: 0,
        newCount: 0,
        conflicts: [],
      };
      continue;
    }

    const conflicts = [];
    let newCount = 0;

    for (const item of incomingList) {
      const { index, matchedBy } = findMatchingIndex(existingList, item);
      if (index !== -1) {
        conflicts.push({
          incoming: item,
          existingMatch: existingList[index],
          matchedBy,
        });
      } else {
        newCount += 1;
      }
    }

    analysis[key] = {
      present: true,
      total: incomingList.length,
      newCount,
      conflicts,
    };
  }

  return analysis;
}

/**
 * Buat nama salinan yang tidak bertabrakan, misal "Krem Polos (Salinan)" atau "(Salinan 2)".
 */
function makeUniqueCopyName(baseName, usedNormalizedNames) {
  const cleanBase = String(baseName || "Item").trim();
  let candidate = `${cleanBase} (Salinan)`;
  let counter = 2;

  while (usedNormalizedNames.has(normalizeName(candidate))) {
    candidate = `${cleanBase} (Salinan ${counter})`;
    counter += 1;
  }

  return candidate;
}

/**
 * Buat ID baru yang dijamin unik saat menduplikat item.
 */
function makeUniqueCopyId(baseId, usedIds, salt) {
  const cleanId = String(baseId || "item").replace(/[^a-zA-Z0-9_-]/g, "");
  let counter = 1;
  let candidate = `${cleanId}-copy-${salt}`;

  while (usedIds.has(candidate)) {
    counter += 1;
    candidate = `${cleanId}-copy-${salt}-${counter}`;
  }

  return candidate;
}

/**
 * Gabungkan item impor ke daftar existing sesuai pilihan resolusi bentrok:
 * - "overwrite": timpa item yang sama (ID atau nama sama) di posisinya
 * - "duplicate": pertahankan item lama & tambahkan item impor sebagai salinan baru
 */
export function mergeCategoryItems(existingList, incomingList, conflictMode = "overwrite") {
  const result = Array.isArray(existingList) ? existingList.map((x) => ({ ...x })) : [];
  if (!Array.isArray(incomingList) || incomingList.length === 0) {
    return { items: result, added: 0, overwritten: 0, duplicated: 0 };
  }

  const usedIds = new Set(result.map((x) => x.id));
  const usedNames = new Set(result.map((x) => normalizeName(x.name)));
  const salt = Date.now().toString(36);

  let added = 0;
  let overwritten = 0;
  let duplicated = 0;

  incomingList.forEach((rawItem, idx) => {
    const item = { ...rawItem };
    const { index } = findMatchingIndex(result, item);

    if (index === -1) {
      // Tidak ada yang sama -> langsung tambahkan
      if (usedIds.has(item.id)) {
        item.id = makeUniqueCopyId(item.id, usedIds, `${salt}${idx}`);
      }
      result.push(item);
      usedIds.add(item.id);
      usedNames.add(normalizeName(item.name));
      added += 1;
      return;
    }

    if (conflictMode === "overwrite") {
      // Timpa item yang sudah ada di posisi aslinya
      const previous = result[index];
      // Jika cocok berdasarkan nama tetapi ID berbeda, pertahankan ID item lama
      // atau pakai ID impor jika belum dipakai item lain di daftar
      const keepId =
        item.id === previous.id || !usedIds.has(item.id) ? item.id : previous.id;

      usedIds.delete(previous.id);
      usedNames.delete(normalizeName(previous.name));

      const updated = { ...item, id: keepId };
      result[index] = updated;

      usedIds.add(updated.id);
      usedNames.add(normalizeName(updated.name));
      overwritten += 1;
    } else {
      // Duplikat: simpan item lama & masukkan item impor sebagai salinan baru
      const newId = makeUniqueCopyId(item.id, usedIds, `${salt}${idx}`);
      const newName = makeUniqueCopyName(item.name, usedNames);

      const copy = { ...item, id: newId, name: newName };
      result.push(copy);

      usedIds.add(copy.id);
      usedNames.add(normalizeName(copy.name));
      duplicated += 1;
    }
  });

  return { items: result, added, overwritten, duplicated };
}
