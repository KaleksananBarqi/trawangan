// Kontrak dan normalizer tipografi teks drawing terpadu untuk kompatibilitas penuh dengan @luxalgo/vela

export const MIN_DRAWING_FONT_SIZE = 8;
export const MAX_DRAWING_FONT_SIZE = 48;
export const DEFAULT_DRAWING_FONT_SIZE = 12;

export const DRAWING_FONT_SIZE_PRESETS = [10, 12, 14, 16, 20, 24, 32, 48] as const;

export const VELA_TEXT_SIZES = ['tiny', 'small', 'normal', 'large', 'huge', 'auto'] as const;
export type VelaTextSize = (typeof VELA_TEXT_SIZES)[number];

export type DrawingTextHAlign = 'left' | 'center' | 'right';
export type DrawingTextVAlign = 'top' | 'center' | 'bottom';

export interface NormalizedDrawingText {
  value: string;
  fontSize: number;
  size: VelaTextSize;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  hAlign: DrawingTextHAlign;
  vAlign: DrawingTextVAlign;
  backgroundColor?: string;
  backgroundOpacity?: number;
  borderColor?: string;
  borderWidth?: number;
}

/**
 * Daftar tipe drawing yang menampilkan kontrol tipografi teks seragam di UI.
 */
export const TEXT_CAPABLE_DRAWING_TYPES: ReadonlySet<string> = new Set([
  // Anotasi & teks
  'text',
  'note',
  'pricenote',
  'comment',
  'callout',
  'pricelabel',
  'signpost',
  // Garis
  'trendline',
  'ray',
  'hline',
  'vline',
  'hray',
  'extendedline',
  'infoline',
  'trendangle',
  'arrow',
  // Bentuk & zona
  'box',
  'rotatedrect',
  'circle',
  'ellipse',
  'triangle',
  // Kanal
  'parallelchannel',
  'disjointchannel',
  'flattopbottom',
  'regressionchannel',
  // Fibonacci & Gann
  'fibretracement',
  'fibextension',
  'fibextensiontrend',
  'fibchannel',
  'fibfan',
  'gannbox',
  'gannsquare',
  // Pengukuran
  'datepricerange',
]);

/**
 * Tipe bentuk yang mendukung pemetaan opt-in `backgroundColor`/`borderColor` ke `drawing.style`.
 */
const STYLE_BACKGROUND_CAPABLE_TYPES: ReadonlySet<string> = new Set([
  'box',
  'rotatedrect',
  'circle',
  'ellipse',
  'triangle',
  'callout',
  'note',
  'pricenote',
  'comment',
  'pricelabel',
  'signpost',
]);

export function isValidVelaTextSize(value: unknown): value is VelaTextSize {
  return typeof value === 'string' && (VELA_TEXT_SIZES as readonly string[]).includes(value);
}

/**
 * Memeriksa apakah tipe drawing mendukung kontrol tipografi teks.
 */
export function isTextCapableDrawingType(type: string | null | undefined): boolean {
  if (!type || typeof type !== 'string') return false;
  return TEXT_CAPABLE_DRAWING_TYPES.has(type.trim().toLowerCase());
}

/**
 * Membatasi ukuran font pada rentang 8-48px.
 */
export function clampDrawingFontSize(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_DRAWING_FONT_SIZE;
  return Math.max(MIN_DRAWING_FONT_SIZE, Math.min(MAX_DRAWING_FONT_SIZE, Math.round(num)));
}

/**
 * Memetakan ukuran piksel (8-48px) ke enum `size` yang wajib valid di renderer `@luxalgo/vela`.
 * Vela mengembalikan `0px` (teks menghilang) bila `text.size` bukan salah satu enum ini.
 */
export function fontSizeToVelaSize(fontSize: number): VelaTextSize {
  const px = clampDrawingFontSize(fontSize);
  if (px <= 10) return 'tiny';
  if (px <= 12) return 'small';
  if (px <= 15) return 'normal';
  if (px <= 20) return 'large';
  return 'huge';
}

/**
 * Memetakan enum `size` Vela ke representasi ukuran piksel default.
 */
export function velaSizeToFontSize(size: VelaTextSize): number {
  switch (size) {
    case 'tiny':
      return 10;
    case 'small':
      return 12;
    case 'normal':
      return 14;
    case 'large':
      return 18;
    case 'huge':
      return 28;
    case 'auto':
    default:
      return DEFAULT_DRAWING_FONT_SIZE;
  }
}

function parsePixelLikeSize(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return clampDrawingFontSize(raw);
  }
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toLowerCase().replace(/px$/, '');
    if (cleaned.length > 0 && /^\d+(\.\d+)?$/.test(cleaned)) {
      return clampDrawingFontSize(Number(cleaned));
    }
  }
  return null;
}

export function normalizeHAlign(value: unknown, fallback: DrawingTextHAlign = 'left'): DrawingTextHAlign {
  if (typeof value !== 'string') return fallback;
  const v = value.trim().toLowerCase();
  if (v === 'left') return 'left';
  if (v === 'right') return 'right';
  if (v === 'center' || v === 'middle') return 'center';
  return fallback;
}

export function normalizeVAlign(value: unknown, fallback: DrawingTextVAlign = 'top'): DrawingTextVAlign {
  if (typeof value !== 'string') return fallback;
  const v = value.trim().toLowerCase();
  if (v === 'top') return 'top';
  if (v === 'bottom') return 'bottom';
  if (v === 'center' || v === 'middle') return 'center';
  return fallback;
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeOpacity(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.min(1, num));
}

function normalizeBorderWidth(value: unknown): number | undefined {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.round(num * 10) / 10);
}

/**
 * Menormalisasi objek teks drawing secara aman dan backward-compatible.
 * Mendukung string mentah, field legacy (`content`, `halign`, `valign: 'middle'`, `align`),
 * serta partial merge terhadap `existing` tanpa menghapus `value` maupun properti lain.
 */
export function normalizeDrawingText(
  raw: unknown,
  existing?: unknown
): NormalizedDrawingText {
  const baseObj =
    existing && typeof existing === 'object' ? (existing as Record<string, unknown>) : null;
  const base: NormalizedDrawingText = baseObj
    ? normalizeSingleTextObject(baseObj, {
        value: '',
        fontSize: DEFAULT_DRAWING_FONT_SIZE,
        size: fontSizeToVelaSize(DEFAULT_DRAWING_FONT_SIZE),
        hAlign: 'left',
        vAlign: 'top',
      })
    : {
        value: '',
        fontSize: DEFAULT_DRAWING_FONT_SIZE,
        size: fontSizeToVelaSize(DEFAULT_DRAWING_FONT_SIZE),
        hAlign: 'left',
        vAlign: 'top',
      };

  if (raw === undefined || raw === null) {
    return base;
  }

  if (typeof raw === 'string') {
    return {
      ...base,
      value: raw,
    };
  }

  if (typeof raw !== 'object') {
    return base;
  }

  return normalizeSingleTextObject(raw as Record<string, unknown>, base);
}

function normalizeSingleTextObject(
  input: Record<string, unknown>,
  base: NormalizedDrawingText
): NormalizedDrawingText {
  const result: NormalizedDrawingText = { ...base };

  // Isi teks: dukung `value` (kanonikal) maupun legacy `content`
  if (typeof input.value === 'string') {
    result.value = input.value;
  } else if (typeof input.content === 'string') {
    result.value = input.content;
  }

  // Sinkronisasi dua arah `fontSize` <-> enum Vela `size`
  const explicitFontSize = parsePixelLikeSize(input.fontSize);
  const numericRawSize = parsePixelLikeSize(input.size);
  const rawSizeLower = typeof input.size === 'string' ? input.size.trim().toLowerCase() : undefined;

  if (explicitFontSize !== null) {
    result.fontSize = explicitFontSize;
    result.size = fontSizeToVelaSize(explicitFontSize);
  } else if (numericRawSize !== null) {
    // Jika AI/kode mengirim angka langsung di `size` (mis. 24), petakan ke enum agar tidak menjadi 0px di Vela
    result.fontSize = numericRawSize;
    result.size = fontSizeToVelaSize(numericRawSize);
  } else if (rawSizeLower && isValidVelaTextSize(rawSizeLower)) {
    result.size = rawSizeLower;
    if (rawSizeLower !== 'auto') {
      result.fontSize = velaSizeToFontSize(rawSizeLower);
    }
  } else {
    // Pastikan selalu valid enum Vela
    result.fontSize = clampDrawingFontSize(result.fontSize);
    if (!isValidVelaTextSize(result.size)) {
      result.size = fontSizeToVelaSize(result.fontSize);
    }
  }

  // Alignment: prioritaskan `hAlign`/`vAlign`, fallback ke legacy `halign`/`valign`/`align`
  const rawH = input.hAlign ?? input.halign ?? input.align;
  if (rawH !== undefined) {
    result.hAlign = normalizeHAlign(rawH, base.hAlign);
  }
  const rawV = input.vAlign ?? input.valign;
  if (rawV !== undefined) {
    result.vAlign = normalizeVAlign(rawV, base.vAlign);
  }

  // Gaya huruf
  if (typeof input.bold === 'boolean') {
    result.bold = input.bold;
  }
  if (typeof input.italic === 'boolean') {
    result.italic = input.italic;
  }

  // Warna teks & dekorasi kotak opsional
  if ('color' in input) {
    const color = normalizeOptionalString(input.color);
    if (color) result.color = color;
    else delete result.color;
  }
  if ('backgroundColor' in input) {
    const bg = normalizeOptionalString(input.backgroundColor);
    if (bg) result.backgroundColor = bg;
    else delete result.backgroundColor;
  }
  if ('backgroundOpacity' in input) {
    const op = normalizeOpacity(input.backgroundOpacity);
    if (op !== undefined) result.backgroundOpacity = op;
    else delete result.backgroundOpacity;
  }
  if ('borderColor' in input) {
    const bc = normalizeOptionalString(input.borderColor);
    if (bc) result.borderColor = bc;
    else delete result.borderColor;
  }
  if ('borderWidth' in input) {
    const bw = normalizeBorderWidth(input.borderWidth);
    if (bw !== undefined) result.borderWidth = bw;
    else delete result.borderWidth;
  }

  return result;
}

/**
 * Menerapkan gaya tipografi dari template ke teks drawing eksisting.
 * Isi `value` eksisting yang non-kosong selalu dipertahankan; `templateText.value`
 * hanya dipakai sebagai fallback ketika drawing belum memiliki teks.
 */
export function mergeDrawingTextTemplateStyle(
  templateText: unknown,
  existingText?: unknown
): NormalizedDrawingText {
  const normalizedExisting = existingText ? normalizeDrawingText(existingText) : null;
  const normalizedTpl = normalizeDrawingText(templateText);
  const existingValue = normalizedExisting?.value ?? '';
  const hasExistingValue = existingValue.trim().length > 0;

  return {
    ...normalizedTpl,
    value: hasExistingValue ? existingValue : normalizedTpl.value,
  };
}

/**
 * Memeriksa apakah properti `backgroundColor` di `text` diisi secara eksplisit oleh pengguna.
 */
export function hasExplicitTextBackground(text: unknown): boolean {
  if (!text || typeof text !== 'object') return false;
  const bg = (text as Record<string, unknown>).backgroundColor;
  if (typeof bg !== 'string') return false;
  const clean = bg.trim().toLowerCase();
  return clean.length > 0 && clean !== 'transparent' && clean !== 'rgba(0, 0, 0, 0)';
}

/**
 * Memetakan properti opt-in `backgroundColor` / `backgroundOpacity` / `borderColor` / `borderWidth`
 * dari `NormalizedDrawingText` ke patch `drawing.style` agar langsung ter-render oleh Vela native
 * pada tipe bentuk/anotasi yang mendukung `style` (tanpa mengubah default transparan `box` biasa).
 */
export function resolveDrawingStylePatchFromText(
  drawingType: string | null | undefined,
  text: NormalizedDrawingText,
  existingStyle?: Record<string, unknown> | null
): Record<string, unknown> | null {
  const cleanType = typeof drawingType === 'string' ? drawingType.trim().toLowerCase() : '';
  if (!STYLE_BACKGROUND_CAPABLE_TYPES.has(cleanType)) return null;

  const patch: Record<string, unknown> = {};
  let changed = false;

  if (text.backgroundColor !== undefined) {
    const bgLower = text.backgroundColor.trim().toLowerCase();
    patch.fillColor = bgLower === 'transparent' ? 'transparent' : text.backgroundColor;
    changed = true;
    if (bgLower !== 'transparent' && text.backgroundOpacity !== undefined) {
      patch.fillOpacity = text.backgroundOpacity;
    }
  }

  if (text.borderColor !== undefined) {
    patch.lineColor = text.borderColor;
    changed = true;
  }

  if (text.borderWidth !== undefined && cleanType === 'box') {
    patch.lineWidth = text.borderWidth;
    changed = true;
  }

  if (!changed) return null;
  return {
    ...(existingStyle && typeof existingStyle === 'object' ? existingStyle : {}),
    ...patch,
  };
}
