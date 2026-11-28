import type { TrendlineAlertGeometry } from '../types/market';

const TRENDLINE_ALERT_DRAWING_TYPES = new Set(['trendline', 'ray', 'extendedline']);

/**
 * Menormalkan stempel waktu (detik maupun milidetik) menjadi milidetik epoch.
 */
export function normalizeTrendlineTimestampMs(ts: number): number {
  if (!Number.isFinite(ts)) return NaN;
  return Math.abs(ts) < 1e12 ? ts * 1000 : ts;
}

/**
 * Memeriksa apakah tipe objek gambar Vela mendukung Trendline Alert.
 */
export function isTrendlineAlertDrawingType(drawingType: string | null | undefined): boolean {
  if (typeof drawingType !== 'string') return false;
  return TRENDLINE_ALERT_DRAWING_TYPES.has(drawingType.trim().toLowerCase());
}

/**
 * Menghitung harga proyeksi garis miring trendline pada `timestampMs` tertentu.
 * Mengembalikan `null` jika garis vertikal (`t1 === t2`), geometri tidak valid,
 * atau waktu evaluasi berada di luar batas segmen garis tanpa ekstensi.
 */
export function computeTrendlinePriceAt(
  geometry: TrendlineAlertGeometry | null | undefined,
  timestampMs: number
): number | null {
  if (!geometry?.p1 || !geometry?.p2) return null;

  const t = normalizeTrendlineTimestampMs(timestampMs);
  const t1 = normalizeTrendlineTimestampMs(geometry.p1.time);
  const t2 = normalizeTrendlineTimestampMs(geometry.p2.time);
  const p1 = geometry.p1.price;
  const p2 = geometry.p2.price;

  if (
    !Number.isFinite(t) ||
    !Number.isFinite(t1) ||
    !Number.isFinite(t2) ||
    !Number.isFinite(p1) ||
    !Number.isFinite(p2)
  ) {
    return null;
  }

  // Guard garis vertikal untuk mencegah pembagian dengan nol
  if (t2 === t1) return null;

  const dtype = typeof geometry.drawingType === 'string' ? geometry.drawingType.toLowerCase() : 'trendline';
  const extendLeft = Boolean(geometry.extendLeft) || dtype === 'extendedline';
  const extendRight = Boolean(geometry.extendRight) || dtype === 'ray' || dtype === 'extendedline';

  const minT = Math.min(t1, t2);
  const maxT = Math.max(t1, t2);

  if (!extendLeft && t < minT) return null;
  if (!extendRight && t > maxT) return null;

  return p1 + ((p2 - p1) / (t2 - t1)) * (t - t1);
}

/**
 * Mengekstrak geometri trendline terstandarisasi dari objek gambar Vela (`trendline`, `ray`, `extendedline`).
 */
export function extractTrendlineGeometryFromDrawing(drawing: any): TrendlineAlertGeometry | null {
  if (!drawing || !isTrendlineAlertDrawingType(drawing.type)) return null;
  if (!Array.isArray(drawing.anchors) || drawing.anchors.length < 2) return null;

  const a1 = drawing.anchors[0];
  const a2 = drawing.anchors[1];
  const t1 = normalizeTrendlineTimestampMs(Number(a1?.time));
  const t2 = normalizeTrendlineTimestampMs(Number(a2?.time));
  const p1 = Number(a1?.price);
  const p2 = Number(a2?.price);

  if (!Number.isFinite(t1) || !Number.isFinite(t2) || !Number.isFinite(p1) || !Number.isFinite(p2)) {
    return null;
  }
  if (t1 === t2) return null;

  const dtype = String(drawing.type).trim().toLowerCase();
  const extendLeft =
    dtype === 'extendedline' ||
    Boolean(drawing.extendLeft ?? drawing.props?.extendLeft ?? drawing.style?.extendLeft);
  const extendRight =
    dtype === 'ray' ||
    dtype === 'extendedline' ||
    Boolean(drawing.extendRight ?? drawing.props?.extendRight ?? drawing.style?.extendRight);

  return {
    p1: { time: t1, price: p1 },
    p2: { time: t2, price: p2 },
    extendLeft,
    extendRight,
    drawingType: dtype,
  };
}
