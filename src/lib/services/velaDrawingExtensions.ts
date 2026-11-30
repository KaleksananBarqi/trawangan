/**
 * Ekstensi alat gambar non-destruktif di atas SDK resmi `@luxalgo/vela` (ADR-0033):
 * - #267: Garis bantu diagonal putus-putus pada Fibo Retracement (`fibretracement`, `showTrendline`)
 * - #268: Garis tengah 0.5 (midline) putus-putus pada Parallel Channel (`parallelchannel`, `showMidline`)
 */
import { getDrawingType, registerDrawingType } from '@luxalgo/vela';
import { trInstant } from '../i18n';

export interface DrawingGuideProjector {
  xOf: (time: number) => number;
  yOf: (price: number, paneId?: string) => number | null | undefined;
}

export type GuideSegment = [number, number, number, number];

let drawingExtensionsRegistered = false;

/**
 * Menghitung segmen piksel garis bantu diagonal (p1 -> p2) untuk Fibo Retracement (#267).
 * Mengembalikan null bila drawing tersembunyi, jangkar belum lengkap, atau `showTrendline === false`.
 */
export function computeFibDiagonalSegment(
  drawing: any,
  proj: DrawingGuideProjector
): GuideSegment | null {
  if (!drawing || drawing.type !== 'fibretracement') return null;
  if (drawing.visible === false || drawing.hidden === true) return null;
  if (drawing.showTrendline === false) return null;

  const anchors = Array.isArray(drawing.anchors) ? drawing.anchors : [];
  const a = anchors[0];
  const b = anchors[1];
  if (!a || !b) return null;

  const x1 = proj.xOf(a.time);
  const x2 = proj.xOf(b.time);
  const y1 = proj.yOf(a.price, drawing.paneId);
  const y2 = proj.yOf(b.price, drawing.paneId);

  if (
    typeof x1 !== 'number' || !Number.isFinite(x1) ||
    typeof x2 !== 'number' || !Number.isFinite(x2) ||
    typeof y1 !== 'number' || !Number.isFinite(y1) ||
    typeof y2 !== 'number' || !Number.isFinite(y2)
  ) {
    return null;
  }

  return [x1, y1, x2, y2];
}

/**
 * Menghitung segmen piksel garis tengah 0.5 (midline) untuk Parallel Channel (#268).
 * Mengembalikan null bila drawing tersembunyi, jangkar belum lengkap, atau `showMidline === false`.
 */
export function computeParallelChannelMidline(
  drawing: any,
  proj: DrawingGuideProjector
): GuideSegment | null {
  if (!drawing || drawing.type !== 'parallelchannel') return null;
  if (drawing.visible === false || drawing.hidden === true) return null;
  if (drawing.showMidline === false) return null;

  const anchors = Array.isArray(drawing.anchors) ? drawing.anchors : [];
  const a = anchors[0];
  const b = anchors[1];
  const c = anchors[2];
  if (!a || !b) return null;

  const offset =
    typeof drawing.offset === 'function'
      ? drawing.offset()
      : c
        ? c.price - (a.price + b.price) / 2
        : 0;

  if (!Number.isFinite(offset) || offset === 0) return null;

  const halfOffset = offset / 2;
  const xa = proj.xOf(a.time);
  const xb = proj.xOf(b.time);
  const ya = proj.yOf(a.price + halfOffset, drawing.paneId);
  const yb = proj.yOf(b.price + halfOffset, drawing.paneId);

  if (
    typeof xa !== 'number' || !Number.isFinite(xa) ||
    typeof xb !== 'number' || !Number.isFinite(xb) ||
    typeof ya !== 'number' || !Number.isFinite(ya) ||
    typeof yb !== 'number' || !Number.isFinite(yb)
  ) {
    return null;
  }

  return [xa, ya, xb, yb];
}

/**
 * Helper bersama untuk memperkaya instance drawing Vela dengan satu properti boolean
 * yang muncul di dialog Settings (`schema()`), tersimpan di `writeProps()`/`readProps()`,
 * dan kompatibel mundur (default `true`) bagi data drawing lama.
 */
function enhanceBooleanDrawingProp(
  instance: any,
  init: any,
  opts: {
    guardKey: string;
    propKey: string;
    label: () => string;
  }
): any {
  if (!instance || instance[opts.guardKey]) return instance;
  instance[opts.guardKey] = true;

  const initProp = init?.props?.[opts.propKey];
  instance[opts.propKey] = typeof initProp === 'boolean' ? initProp : true;

  const origSchema = typeof instance.schema === 'function' ? instance.schema.bind(instance) : null;
  if (origSchema) {
    instance.schema = () => {
      const base = origSchema();
      const fields = Array.isArray(base?.fields) ? [...base.fields] : [];
      if (!fields.some((f: any) => f?.path === opts.propKey)) {
        fields.push({
          path: opts.propKey,
          label: opts.label(),
          kind: 'boolean',
          group: 'line',
        });
      }
      return { ...base, fields };
    };
  }

  const origWriteProps = typeof instance.writeProps === 'function' ? instance.writeProps.bind(instance) : null;
  instance.writeProps = () => ({
    ...(origWriteProps ? origWriteProps() : {}),
    [opts.propKey]: instance[opts.propKey] !== false,
  });

  const origReadProps = typeof instance.readProps === 'function' ? instance.readProps.bind(instance) : null;
  instance.readProps = (props: any) => {
    if (origReadProps) origReadProps(props);
    instance[opts.propKey] = typeof props?.[opts.propKey] === 'boolean' ? props[opts.propKey] : true;
  };

  return instance;
}

/**
 * Mendaftarkan ekstensi tipe gambar `fibretracement` (#267) dan `parallelchannel` (#268)
 * secara idempoten melalui API resmi `registerDrawingType` milik `@luxalgo/vela`.
 */
export function ensureVelaDrawingExtensionsRegistered(): void {
  if (drawingExtensionsRegistered) return;
  drawingExtensionsRegistered = true;

  const specs = [
    {
      type: 'fibretracement',
      guardKey: '__trawanganFibDiagEnhanced',
      propKey: 'showTrendline',
      label: () => trInstant('Garis Bantu Diagonal', 'Garis Bantu Diagonal', 'Diagonal Guide'),
    },
    {
      type: 'parallelchannel',
      guardKey: '__trawanganChannelMidEnhanced',
      propKey: 'showMidline',
      label: () => trInstant('Garis Tengah 0.5', 'Garis Tengah 0.5', 'Midline (0.5)'),
    },
  ];

  try {
    for (const spec of specs) {
      const meta = typeof getDrawingType === 'function' ? getDrawingType(spec.type as any) : null;
      if (meta && typeof meta.create === 'function') {
        const origCreate = meta.create;
        registerDrawingType({
          ...meta,
          create: (init: any) => enhanceBooleanDrawingProp(origCreate(init), init, spec),
        });
      }
    }
  } catch (err) {
    console.warn('[velaDrawingExtensions] Gagal mendaftarkan ekstensi drawing:', err);
  }
}

/**
 * Merender garis bantu putus-putus tipis (1px, opacity lembut sesuai visual restraint DESIGN.md).
 */
function paintDashedGuideSegment(
  ctx: CanvasRenderingContext2D,
  seg: GuideSegment | null,
  color: string
): void {
  if (!seg) return;
  const [x1, y1, x2, y2] = seg;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.65 * ctx.globalAlpha;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

/**
 * Membungkus DrawingPainter milik sel Vela (idempoten) agar merender garis diagonal Fibo (#267)
 * dan garis tengah 0.5 Parallel Channel (#268) tepat pada frame & clip canvas yang sama.
 */
export function attachDrawingGuidePainter(cell: any): void {
  ensureVelaDrawingExtensionsRegistered();
  const chart = cell?.chart || cell?.inner;
  const nativeRenderer = chart?.renderer?.renderer || chart?.renderer;
  const painter = nativeRenderer?.userDrawings?.painter;
  if (!painter || typeof painter.paintOne !== 'function' || painter.__trawanganGuideExt) {
    return;
  }

  painter.__trawanganGuideExt = true;
  const origPaintOne = painter.paintOne.bind(painter);
  painter.paintOne = (ctx: CanvasRenderingContext2D, d: any, proj: any, theme: any) => {
    origPaintOne(ctx, d, proj, theme);
    if (!d) return;
    if (d.type === 'fibretracement') {
      const seg = computeFibDiagonalSegment(d, proj);
      const color = d.style?.lineColor || theme?.textColor || '#a3a3a3';
      paintDashedGuideSegment(ctx, seg, color);
    } else if (d.type === 'parallelchannel') {
      const seg = computeParallelChannelMidline(d, proj);
      const color = d.style?.lineColor || theme?.textColor || '#a3a3a3';
      paintDashedGuideSegment(ctx, seg, color);
    }
  };
}
