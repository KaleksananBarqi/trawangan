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
 * Hasil normalisasi teks drawing yang mengizinkan `fontSize`/`size` tetap `undefined`
 * pada objek metrik agar tetap reaktif terhadap `appSettings.fontSize`.
 */
export type NormalizedDrawingTextForType = Omit<NormalizedDrawingText, 'fontSize' | 'size'> & {
  fontSize?: number;
  size?: VelaTextSize;
};

/**
 * Daftar tipe objek metrik yang tipografinya otomatis mengikuti `appSettings.fontSize`
 * selama pengguna tidak menetapkan override `text.fontSize` secara eksplisit.
 */
export const METRIC_DRAWING_TYPES: ReadonlySet<string> = new Set([
  'position',
  'longposition',
  'shortposition',
  'datepricerange',
  'pricenote',
  'pricelabel',
]);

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
  'crossline',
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
 * Daftar tipe drawing bergaya plat/gelembung yang merender latar & border langsung dari `drawing.style` di Vela native.
 */
export const PLATE_STYLE_DRAWING_TYPES: ReadonlySet<string> = new Set([
  'callout',
  'comment',
  'note',
  'pricenote',
  'pricelabel',
  'signpost',
]);

/**
 * Daftar tipe drawing yang merender pill latar label teks dari `drawing.text.backgroundColor`
 * tanpa menimpa `drawing.style.fillColor` milik shape.
 */
export const LABEL_PILL_DRAWING_TYPES: ReadonlySet<string> = new Set([
  'box',
  'hline',
  'hray',
  'vline',
  'crossline',
  'trendline',
  'ray',
  'extendedline',
  'infoline',
  'trendangle',
  'arrow',
  'text',
  'rotatedrect',
  'circle',
  'ellipse',
  'triangle',
  'parallelchannel',
  'disjointchannel',
  'flattopbottom',
  'regressionchannel',
  'fibretracement',
  'fibextension',
  'fibextensiontrend',
  'fibchannel',
  'fibfan',
  'gannbox',
  'gannsquare',
  'datepricerange',
]);

/**
 * Daftar tipe drawing yang mendukung kontrol perataan teks `hAlign` dan `vAlign`.
 */
export const ALIGNMENT_CAPABLE_DRAWING_TYPES: ReadonlySet<string> = new Set([
  'box',
  'rotatedrect',
  'circle',
  'ellipse',
  'triangle',
  'parallelchannel',
  'disjointchannel',
  'flattopbottom',
  'regressionchannel',
  'fibretracement',
  'fibextension',
  'fibextensiontrend',
  'fibchannel',
  'fibfan',
  'gannbox',
  'gannsquare',
  'datepricerange',
  'hline',
  'hray',
  'vline',
  'crossline',
  'trendline',
  'ray',
  'extendedline',
  'infoline',
  'trendangle',
  'arrow',
]);

/**
 * Daftar tipe drawing garis miring/linear yang menempatkan label sepanjang segmen.
 */
export const LINEAR_DRAWING_TYPES: ReadonlySet<string> = new Set([
  'trendline',
  'ray',
  'extendedline',
  'infoline',
  'trendangle',
  'arrow',
]);

/**
 * Daftar tipe drawing garis horizontal.
 */
export const HORIZONTAL_LINE_TYPES: ReadonlySet<string> = new Set(['hline', 'hray', 'crossline']);

/**
 * Alias kompatibilitas mundur menuju `PLATE_STYLE_DRAWING_TYPES`.
 * Shape seperti `box` kini memakai `LABEL_PILL_DRAWING_TYPES` agar fill shape tetap terpisah dari pill teks.
 */
export const STYLE_BACKGROUND_CAPABLE_TYPES: ReadonlySet<string> = PLATE_STYLE_DRAWING_TYPES;

/**
 * 5 ukuran tipografi asli yang benar-benar dirender berbeda oleh `@luxalgo/vela@0.8.3` (`namedFontSize`).
 */
export const VELA_RENDERED_SIZE_PRESETS: ReadonlyArray<{
  size: Exclude<VelaTextSize, 'auto'>;
  px: number;
  label: string;
}> = [
  { size: 'tiny', px: 10, label: 'Tiny' },
  { size: 'small', px: 12, label: 'Small' },
  { size: 'normal', px: 14, label: 'Normal' },
  { size: 'large', px: 18, label: 'Large' },
  { size: 'huge', px: 28, label: 'Huge' },
];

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
 * Memeriksa apakah tipe drawing termasuk objek metrik dengan ukuran font reaktif terhadap tema.
 */
export function isMetricDrawingType(type: string | null | undefined): boolean {
  if (!type || typeof type !== 'string') return false;
  return METRIC_DRAWING_TYPES.has(type.trim().toLowerCase());
}

/**
 * Memeriksa apakah objek teks memiliki override `fontSize` atau `size` eksplisit (selain `'auto'`).
 */
export function hasExplicitDrawingFontSize(text: unknown): boolean {
  if (!text || typeof text !== 'object') return false;
  const obj = text as Record<string, unknown>;
  if (parsePixelLikeSize(obj.fontSize) !== null) return true;
  if (parsePixelLikeSize(obj.size) !== null) return true;
  if (typeof obj.size === 'string') {
    const clean = obj.size.trim().toLowerCase();
    return clean !== 'auto' && isValidVelaTextSize(clean);
  }
  return false;
}

/**
 * Memeriksa apakah tipe drawing memetakan background & border teks ke `drawing.style` (khusus tipe plat/gelembung).
 */
export function supportsStyleBackground(type: string | null | undefined): boolean {
  if (!type || typeof type !== 'string') return false;
  return PLATE_STYLE_DRAWING_TYPES.has(type.trim().toLowerCase());
}

/**
 * Memeriksa apakah tipe drawing mendukung kontrol perataan horizontal/vertikal (`hAlign`/`vAlign`).
 */
export function supportsAlignmentControls(type: string | null | undefined): boolean {
  if (!type || typeof type !== 'string') return false;
  return ALIGNMENT_CAPABLE_DRAWING_TYPES.has(type.trim().toLowerCase());
}

/**
 * Memeriksa apakah tipe drawing mendukung pill latar label teks opsional (`text.backgroundColor`).
 */
export function supportsTextPill(type: string | null | undefined): boolean {
  if (!type || typeof type !== 'string') return false;
  return LABEL_PILL_DRAWING_TYPES.has(type.trim().toLowerCase());
}

/**
 * Memeriksa apakah tipe drawing termasuk garis miring/linear yang memakai posisi Pangkal/Tengah/Ujung.
 */
export function isLinearDrawingType(type: string | null | undefined): boolean {
  if (!type || typeof type !== 'string') return false;
  return LINEAR_DRAWING_TYPES.has(type.trim().toLowerCase());
}

/**
 * Memeriksa apakah tipe drawing termasuk garis horizontal (`hline` atau `hray`).
 */
export function isHorizontalLineType(type: string | null | undefined): boolean {
  if (!type || typeof type !== 'string') return false;
  return HORIZONTAL_LINE_TYPES.has(type.trim().toLowerCase());
}

/**
 * Mengonversi warna hex (`#rgb` / `#rrggbb`) menjadi `rgba(...)` dengan opasitas `0..1`
 * karena renderer `paintBubble`/`paintTextPlate` Vela hanya membaca `style.fillColor` tanpa `fillOpacity`.
 */
export function applyOpacityToColor(color: string, opacity?: number): string {
  const clean = color.trim();
  if (typeof opacity !== 'number' || !Number.isFinite(opacity)) return clean;
  const alpha = Math.max(0, Math.min(1, Math.round(opacity * 100) / 100));
  if (alpha >= 1) return clean;
  const shortHex = /^#([0-9a-f]{3})$/i.exec(clean);
  if (shortHex) {
    const [r, g, b] = shortHex[1].split('').map((ch) => parseInt(ch + ch, 16));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const fullHex = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(clean);
  if (fullHex) {
    const hex = fullHex[1];
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(clean);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  return clean;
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
  if (value === null || value === undefined || value === '') return undefined;
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return undefined;
  return Math.max(0, Math.min(1, num));
}

function normalizeBorderWidth(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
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
  existing?: unknown,
  defaultFontSize: number = DEFAULT_DRAWING_FONT_SIZE
): NormalizedDrawingText {
  const resolvedDefaultFontSize = clampDrawingFontSize(defaultFontSize);
  const initialBase: NormalizedDrawingText = {
    value: '',
    fontSize: resolvedDefaultFontSize,
    size: fontSizeToVelaSize(resolvedDefaultFontSize),
    hAlign: 'left',
    vAlign: 'top',
  };
  const baseObj =
    existing && typeof existing === 'object' ? (existing as Record<string, unknown>) : null;
  const base: NormalizedDrawingText = baseObj
    ? normalizeSingleTextObject(baseObj, initialBase)
    : initialBase;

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

/**
 * Menormalisasi teks drawing dengan membedakan semantik teks manual vs objek metrik:
 * - Untuk teks manual (non-metrik), `fontSize` dan `size` selalu terisi (default ke `defaultFontSize`).
 * - Untuk objek metrik (`position`, `longposition`, `shortposition`, `datepricerange`, `pricenote`, `pricelabel`),
 *   `fontSize` dan `size` dibiarkan `undefined` bila tidak diset eksplisit pada `raw` maupun `existing`
 *   agar tetap reaktif terhadap `appSettings.fontSize`.
 */
export function normalizeDrawingTextForType(
  drawingType: string | null | undefined,
  raw: unknown,
  existing?: unknown,
  defaultFontSize: number = DEFAULT_DRAWING_FONT_SIZE
): NormalizedDrawingTextForType {
  const normalized = normalizeDrawingText(raw, existing, defaultFontSize);
  if (
    isMetricDrawingType(drawingType) &&
    !hasExplicitDrawingFontSize(raw) &&
    !hasExplicitDrawingFontSize(existing)
  ) {
    const reactive: NormalizedDrawingTextForType = { ...normalized };
    delete reactive.fontSize;
    delete reactive.size;
    return reactive;
  }
  return normalized;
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
  if (rawH !== undefined && rawH !== null) {
    result.hAlign = normalizeHAlign(rawH, base.hAlign);
  }
  const rawV = input.vAlign ?? input.valign;
  if (rawV !== undefined && rawV !== null) {
    result.vAlign = normalizeVAlign(rawV, base.vAlign);
  }

  // Gaya huruf
  if (typeof input.bold === 'boolean') {
    result.bold = input.bold;
  }
  if (typeof input.italic === 'boolean') {
    result.italic = input.italic;
  }

  // Warna teks & dekorasi kotak opsional (abaikan `null` agar partial update serde Option::None tidak menghapus nilai lama)
  if ('color' in input && input.color !== undefined && input.color !== null) {
    const color = normalizeOptionalString(input.color);
    if (color) result.color = color;
    else delete result.color;
  }
  if ('backgroundColor' in input && input.backgroundColor !== undefined && input.backgroundColor !== null) {
    const bg = normalizeOptionalString(input.backgroundColor);
    if (bg) result.backgroundColor = bg;
    else delete result.backgroundColor;
  }
  if ('backgroundOpacity' in input && input.backgroundOpacity !== undefined && input.backgroundOpacity !== null) {
    const op = normalizeOpacity(input.backgroundOpacity);
    if (op !== undefined) result.backgroundOpacity = op;
    else delete result.backgroundOpacity;
  }
  if ('borderColor' in input && input.borderColor !== undefined && input.borderColor !== null) {
    const bc = normalizeOptionalString(input.borderColor);
    if (bc) result.borderColor = bc;
    else delete result.borderColor;
  }
  if ('borderWidth' in input && input.borderWidth !== undefined && input.borderWidth !== null) {
    const bw = normalizeBorderWidth(input.borderWidth);
    if (bw !== undefined) result.borderWidth = bw;
    else delete result.borderWidth;
  }

  return result;
}

/**
 * Menerapkan teks dan gaya tipografi dari template (`includeText: true`) ke drawing eksisting.
 * - Jika template memiliki `value` non-kosong, `value` template diterapkan agar label template
 *   seperti "SL", "SH", atau "OB 15m" langsung terpasang sesuai pilihan "Sertakan teks label".
 * - Jika template tidak memiliki `value` (kosong), `value` eksisting tetap dipertahankan.
 */
export function mergeDrawingTextTemplateStyle(
  templateText: unknown,
  existingText?: unknown
): NormalizedDrawingText {
  const normalizedExisting = existingText ? normalizeDrawingText(existingText) : null;
  // Gunakan existingText sebagai base agar field yang tidak disetel pada template parsial tetap utuh
  const merged = normalizeDrawingText(templateText, existingText);
  const tplObj =
    templateText && typeof templateText === 'object'
      ? (templateText as Record<string, unknown>)
      : null;
  const rawTplValue =
    typeof templateText === 'string'
      ? templateText
      : typeof tplObj?.value === 'string'
        ? tplObj.value
        : typeof tplObj?.content === 'string'
          ? tplObj.content
          : '';
  const hasTemplateValue = rawTplValue.trim().length > 0;
  const existingValue = normalizedExisting?.value ?? '';

  return {
    ...merged,
    value: hasTemplateValue ? rawTplValue : existingValue,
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
 * Memetakan properti `backgroundColor` / `backgroundOpacity` / `borderColor` / `borderWidth`
 * dari `NormalizedDrawingText` ke patch `drawing.style` KHUSUS untuk `PLATE_STYLE_DRAWING_TYPES`.
 * Shape seperti `box`, `rotatedrect`, `circle`, `ellipse`, dan `triangle` sengaja tidak dipetakan
 * agar `text.backgroundColor` (pill label) tidak menimpa `style.fillColor` atau `style.lineColor` milik shape.
 */
export function resolveDrawingStylePatchFromText(
  drawingType: string | null | undefined,
  text: NormalizedDrawingText | NormalizedDrawingTextForType,
  existingStyle?: Record<string, unknown> | null
): Record<string, unknown> | null {
  const cleanType = typeof drawingType === 'string' ? drawingType.trim().toLowerCase() : '';
  if (!PLATE_STYLE_DRAWING_TYPES.has(cleanType)) return null;

  const patch: Record<string, unknown> = {};
  let changed = false;

  // `fillOpacity` opsional tetap disertakan agar persistensi/template utuh, sementara alpha sudah tertanam di `fillColor`
  if (text.backgroundColor !== undefined) {
    const bgLower = text.backgroundColor.trim().toLowerCase();
    if (bgLower === 'transparent' || bgLower === 'rgba(0, 0, 0, 0)') {
      patch.fillColor = 'transparent';
    } else {
      // Sematkan alpha langsung ke `fillColor` agar `paintBubble`/`paintTextPlate` Vela merender opasitas nyata
      patch.fillColor = applyOpacityToColor(text.backgroundColor, text.backgroundOpacity);
      if (text.backgroundOpacity !== undefined) {
        patch.fillOpacity = text.backgroundOpacity;
      }
    }
    changed = true;
  }

  if (text.borderColor !== undefined) {
    patch.lineColor = text.borderColor;
    changed = true;
  }

  if (text.borderWidth !== undefined) {
    patch.lineWidth = text.borderWidth;
    changed = true;
  }

  if (!changed) return null;
  return {
    ...(existingStyle && typeof existingStyle === 'object' ? existingStyle : {}),
    ...patch,
  };
}
