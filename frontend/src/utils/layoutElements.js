/**
 * layoutElements.js
 * Definisi font, pabrik elemen default, dan sanitasi untuk elemen tambahan pada layout:
 * 1. "qrcode" — QR Code halaman akhir Nextcloud sesi
 * 2. "text"   — Teks reguler dengan font & gaya dasar yang bisa dikustomisasi
 */

export const BOOTH_NAME_TOKEN = "{{booth_name}}";

export const TEXT_FONT_OPTIONS = [
  {
    value: "Plus Jakarta Sans",
    label: "Plus Jakarta Sans (Modern)",
    cssStack: "'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif",
  },
  {
    value: "Montserrat",
    label: "Montserrat (Geometris)",
    cssStack: "'Montserrat', ui-sans-serif, system-ui, sans-serif",
  },
  {
    value: "Bricolage Grotesque",
    label: "Bricolage Grotesque (Display)",
    cssStack: "'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif",
  },
  {
    value: "Tentang Nanti",
    label: "Tentang Nanti (Tulisan Tangan)",
    cssStack: "'Tentang Nanti', cursive, sans-serif",
  },
  {
    value: "Playfair Display",
    label: "Playfair Display (Serif Elegan)",
    cssStack: "'Playfair Display', Georgia, serif",
  },
  {
    value: "Caveat",
    label: "Caveat (Tulisan Tangan)",
    cssStack: "'Caveat', cursive, sans-serif",
  },
  {
    value: "Space Mono",
    label: "Space Mono (Retro Mono)",
    cssStack: "'Space Mono', ui-monospace, monospace",
  },
  {
    value: "Georgia",
    label: "Georgia (Klasik)",
    cssStack: "Georgia, 'Times New Roman', serif",
  },
];

export function getFontCssStack(fontFamily) {
  const match = TEXT_FONT_OPTIONS.find((f) => f.value === fontFamily);
  return match ? match.cssStack : TEXT_FONT_OPTIONS[0].cssStack;
}

/**
 * Mengganti variabel teks dinamis seperti {{booth_name}} dengan nama photobox aktif.
 */
export function resolveElementText(rawText, vars = {}) {
  const str = typeof rawText === "string" ? rawText : "";
  const boothName =
    typeof vars?.boothName === "string" && vars.boothName.trim()
      ? vars.boothName.trim()
      : "Photobox";
  return str.replace(
    /\{\{\s*(booth_name|boothName|nama_photobox|nama_booth)\s*\}\}/gi,
    boothName
  );
}

export function layoutHasQrCode(layout) {
  return (
    Array.isArray(layout?.elements) &&
    layout.elements.some((el) => el && el.type === "qrcode")
  );
}

export function createDefaultQrElement(layout) {
  const cw = Math.max(100, Number(layout?.canvasWidth) || 1200);
  const ch = Math.max(100, Number(layout?.canvasHeight) || 1800);
  const size = Math.max(80, Math.min(220, Math.round(Math.min(cw, ch) * 0.22)));
  return {
    id: `qr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: "qrcode",
    label: "QR Nextcloud",
    x: Math.max(20, cw - size - 40),
    y: Math.max(20, ch - size - 40),
    width: size,
    height: size,
    fgColor: "#13151F",
    bgColor: "#FFFFFF",
    transparentBg: false,
    padding: 8,
    borderRadius: 10,
  };
}

export function createDefaultTextElement(layout, existingCount = 0) {
  const cw = Math.max(100, Number(layout?.canvasWidth) || 1200);
  const ch = Math.max(100, Number(layout?.canvasHeight) || 1800);
  const width = Math.max(140, Math.min(cw - 80, Math.round(cw * 0.65)));
  const height = Math.max(60, Math.round(ch * 0.065));
  const fontSize = Math.max(18, Math.min(64, Math.round(cw * 0.045)));
  return {
    id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: "text",
    label: `Teks ${existingCount + 1}`,
    text: "Photobox Memories",
    x: Math.round((cw - width) / 2),
    y: Math.max(20, ch - height - 48),
    width,
    height,
    fontFamily: "Plus Jakarta Sans",
    fontSize,
    fontWeight: "700",
    fontStyle: "normal",
    textAlign: "center",
    color: "#13151F",
    bgColor: "",
    borderRadius: 0,
    letterSpacing: 0,
    lineHeight: 1.2,
  };
}

function sanitizeColor(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return trimmed;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

export function sanitizeLayoutElements(rawElements) {
  if (!Array.isArray(rawElements)) return [];
  const allowedFonts = new Set(TEXT_FONT_OPTIONS.map((f) => f.value));

  return rawElements
    .filter((el) => el && typeof el === "object" && (el.type === "qrcode" || el.type === "text"))
    .map((el, idx) => {
      const base = {
        id: String(el.id || `${el.type}-${Date.now()}-${idx}`),
        type: el.type,
        label: String(el.label || (el.type === "qrcode" ? "QR Nextcloud" : `Teks ${idx + 1}`)).slice(0, 60),
        x: Math.round(Number(el.x) || 0),
        y: Math.round(Number(el.y) || 0),
        width: Math.max(40, Math.round(Number(el.width) || 160)),
        height: Math.max(40, Math.round(Number(el.height) || 80)),
      };

      if (el.type === "qrcode") {
        const qrSize = Math.max(
          40,
          Math.round(Number(el.width) || Number(el.height) || 160)
        );
        return {
          ...base,
          width: qrSize,
          height: qrSize,
          fgColor: sanitizeColor(el.fgColor, "#13151F"),
          bgColor: sanitizeColor(el.bgColor, "#FFFFFF"),
          transparentBg: Boolean(el.transparentBg),
          padding: Math.max(0, Math.min(48, Math.round(Number(el.padding) || 0))),
          borderRadius: Math.max(0, Math.min(48, Math.round(Number(el.borderRadius) || 0))),
        };
      }

      const fontFamily = allowedFonts.has(el.fontFamily)
        ? el.fontFamily
        : "Plus Jakarta Sans";
      const fontWeight = ["400", "600", "700"].includes(String(el.fontWeight))
        ? String(el.fontWeight)
        : "700";
      const fontStyle = el.fontStyle === "italic" ? "italic" : "normal";
      const textAlign = ["left", "center", "right"].includes(el.textAlign)
        ? el.textAlign
        : "center";

      return {
        ...base,
        text: typeof el.text === "string" ? el.text.slice(0, 300) : "Photobox",
        fontFamily,
        fontSize: Math.max(10, Math.min(240, Math.round(Number(el.fontSize) || 32))),
        fontWeight,
        fontStyle,
        textAlign,
        color: sanitizeColor(el.color, "#13151F"),
        bgColor: el.bgColor ? sanitizeColor(el.bgColor, "") : "",
        borderRadius: Math.max(0, Math.min(48, Math.round(Number(el.borderRadius) || 0))),
        letterSpacing: Math.max(-4, Math.min(24, Number(el.letterSpacing) || 0)),
        lineHeight: Math.max(0.9, Math.min(2.4, Number(el.lineHeight) || 1.2)),
      };
    });
}
