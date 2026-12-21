/**
 * Modul Murni Auto-Crop & 4-Region Axis Stitching untuk Mobile Share Snapshot
 *
 * Mengenkapsulasi:
 * 1. Kalkulasi bounding box Trade Plan dari geometri kanvas & koordinat viewport.
 * 2. Penentuan area potong (crop rect) isotropik agar candlestick tidak terdistorsi,
 *    termasuk fallback ke candle terbaru bila belum ada plan atau plan di luar viewport.
 * 3. Transformasi pan & zoom manual yang ter-clamp rapi ke batas area plot.
 * 4. Pemotongan & penyambungan 4 regio kanvas (Plot + Price Scale Kanan + Time Axis Bawah + Sudut)
 *    sehingga sumbu harga dan waktu tetap sejajar 1:1 dengan potongan candle.
 */

import type { SnapshotMobileCropMode } from '../types/market';
import type { ParsedTradingPlan } from './planParserService';
import { priceScaleOverlayController } from './priceScaleOverlayController';
import { chartDrawingController } from './chartDrawingController';

export interface SnapshotPlanBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  hasXBounds: boolean;
  hasYBounds: boolean;
  visibleInViewport: boolean;
  partiallyVisible: boolean;
}

export interface SnapshotChartGeometry {
  containerWidth: number;
  containerHeight: number;
  plotOffsetLeft: number;
  plotOffsetTop: number;
  plotWidth: number;
  plotHeight: number;
  priceAxisWidth: number;
  timeAxisHeight: number;
  planBounds: SnapshotPlanBounds | null;
}

export interface MobileCropTransform {
  panX: number;
  panY: number;
  zoom: number;
}

export interface ComputedCropResult {
  cropMode: SnapshotMobileCropMode;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  srcPlotW: number;
  srcPlotH: number;
  srcPriceAxisW: number;
  srcTimeAxisH: number;
  scaleX: number;
  scaleY: number;
  appliedPanX: number;
  appliedPanY: number;
  offScreenFallback: boolean;
  isManualAdjusted: boolean;
}

export interface CropDestRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const DEFAULT_MOBILE_CROP_TRANSFORM: MobileCropTransform = {
  panX: 0,
  panY: 0,
  zoom: 1,
};

function clamp(val: number, min: number, max: number): number {
  if (max <= min) return min;
  return Math.min(max, Math.max(min, val));
}

/**
 * Mengecek apakah transformasi crop manual menyimpang dari posisi Auto-Crop default.
 */
export function isManualCropAdjusted(transform?: Partial<MobileCropTransform> | null): boolean {
  if (!transform) return false;
  const panX = typeof transform.panX === 'number' && Number.isFinite(transform.panX) ? transform.panX : 0;
  const panY = typeof transform.panY === 'number' && Number.isFinite(transform.panY) ? transform.panY : 0;
  const zoom = typeof transform.zoom === 'number' && Number.isFinite(transform.zoom) ? transform.zoom : 1;
  return Math.abs(panX) > 0.5 || Math.abs(panY) > 0.5 || Math.abs(zoom - 1) > 0.01;
}

/**
 * Menghitung dimensi piksel plot dan sumbu pada kanvas sumber secara konsisten
 * untuk dipakai bersama oleh `computeMobileCropRect` dan `resolveMobileSnapshotCropInfo`.
 */
export function resolveSourceAxisPixels(
  sourceWidth: number,
  sourceHeight: number,
  geometry?: SnapshotChartGeometry | null
): {
  safeSrcW: number;
  safeSrcH: number;
  scaleX: number;
  scaleY: number;
  srcPlotW: number;
  srcPlotH: number;
  srcPriceAxisW: number;
  srcTimeAxisH: number;
} {
  const safeSrcW = Math.max(1, Math.round(sourceWidth));
  const safeSrcH = Math.max(1, Math.round(sourceHeight));

  const containerW = geometry && geometry.containerWidth > 0 ? geometry.containerWidth : safeSrcW;
  const containerH = geometry && geometry.containerHeight > 0 ? geometry.containerHeight : safeSrcH;
  const scaleX = safeSrcW / containerW;
  const scaleY = safeSrcH / containerH;

  const rawPriceAxisW = geometry ? geometry.priceAxisWidth : Math.round(containerW * 0.06);
  const rawTimeAxisH = geometry ? geometry.timeAxisHeight : Math.round(containerH * 0.04);

  const srcPriceAxisW = Math.round(clamp(rawPriceAxisW * scaleX, 0, safeSrcW * 0.3));
  const srcTimeAxisH = Math.round(clamp(rawTimeAxisH * scaleY, 0, safeSrcH * 0.25));
  const srcPlotW = Math.max(1, safeSrcW - srcPriceAxisW);
  const srcPlotH = Math.max(1, safeSrcH - srcTimeAxisH);

  return {
    safeSrcW,
    safeSrcH,
    scaleX,
    scaleY,
    srcPlotW,
    srcPlotH,
    srcPriceAxisW,
    srcTimeAxisH,
  };
}

/**
 * Menghitung ukuran strip sumbu harga kanan dan sumbu waktu bawah pada kanvas tujuan
 * serta rasio aspek area plot tujuan (destPlotW / destPlotH).
 */
export function resolveDestPlotMetrics(
  destWidth: number,
  destHeight: number,
  srcPriceAxisW: number,
  srcTimeAxisH: number,
  scale: number
): {
  destPlotW: number;
  destPlotH: number;
  destPriceAxisW: number;
  destTimeAxisH: number;
  targetPlotAspect: number;
} {
  const safeW = Math.max(1, destWidth);
  const safeH = Math.max(1, destHeight);

  const destPriceAxisW =
    srcPriceAxisW > 0
      ? Math.round(clamp(56 * scale, 42 * scale, Math.min(76 * scale, safeW * 0.25)))
      : 0;
  const destTimeAxisH =
    srcTimeAxisH > 0
      ? Math.round(clamp(22 * scale, 18 * scale, Math.min(28 * scale, safeH * 0.15)))
      : 0;

  const destPlotW = Math.max(1, safeW - destPriceAxisW);
  const destPlotH = Math.max(1, safeH - destTimeAxisH);

  return {
    destPlotW,
    destPlotH,
    destPriceAxisW,
    destTimeAxisH,
    targetPlotAspect: destPlotW / destPlotH,
  };
}

/**
 * Menghitung koordinat pemotongan (crop rect) pada kanvas sumber untuk Mobile Share Mode.
 * - Mode 'full-chart': mengembalikan seluruh area plot tanpa pemotongan.
 * - Mode 'auto-plan': membidik bounding box Trade Plan + margin konteks (~22%), mengunci rasio
 *   aspek target secara isotropik agar candle tidak gepeng, lalu menerapkan pan/zoom manual.
 */
export function computeMobileCropRect(
  sourceWidth: number,
  sourceHeight: number,
  targetPlotAspect: number,
  cropMode: SnapshotMobileCropMode,
  geometry?: SnapshotChartGeometry | null,
  transform?: Partial<MobileCropTransform> | null
): ComputedCropResult {
  const safeAspect = Number.isFinite(targetPlotAspect) && targetPlotAspect > 0 ? targetPlotAspect : 0.8;
  const {
    scaleX,
    scaleY,
    srcPlotW,
    srcPlotH,
    srcPriceAxisW,
    srcTimeAxisH,
  } = resolveSourceAxisPixels(sourceWidth, sourceHeight, geometry);

  const panX = typeof transform?.panX === 'number' && Number.isFinite(transform.panX) ? transform.panX : 0;
  const panY = typeof transform?.panY === 'number' && Number.isFinite(transform.panY) ? transform.panY : 0;
  const zoom = typeof transform?.zoom === 'number' && Number.isFinite(transform.zoom)
    ? clamp(transform.zoom, 0.5, 3.0)
    : 1;
  const manualAdjusted = isManualCropAdjusted({ panX, panY, zoom });

  if (cropMode === 'full-chart') {
    return {
      cropMode,
      cropX: 0,
      cropY: 0,
      cropW: srcPlotW,
      cropH: srcPlotH,
      srcPlotW,
      srcPlotH,
      srcPriceAxisW,
      srcTimeAxisH,
      scaleX,
      scaleY,
      appliedPanX: 0,
      appliedPanY: 0,
      offScreenFallback: false,
      isManualAdjusted: false,
    };
  }

  let baseW: number;
  let baseH: number;
  let centerX: number;
  let centerY: number;
  let offScreenFallback = false;

  const pb = geometry?.planBounds ?? null;
  if (pb && pb.visibleInViewport) {
    const plotLeft = geometry?.plotOffsetLeft ?? 0;
    const plotTop = geometry?.plotOffsetTop ?? 0;

    // Konversi koordinat container ke piksel plot kanvas sumber lalu clamp ke area terlihat
    const rawMinX = pb.hasXBounds ? (pb.minX - plotLeft) * scaleX : srcPlotW * 0.2;
    const rawMaxX = pb.hasXBounds ? (pb.maxX - plotLeft) * scaleX : srcPlotW * 0.92;
    const rawMinY = pb.hasYBounds ? (pb.minY - plotTop) * scaleY : srcPlotH * 0.15;
    const rawMaxY = pb.hasYBounds ? (pb.maxY - plotTop) * scaleY : srcPlotH * 0.85;

    const visMinX = clamp(Math.min(rawMinX, rawMaxX), 0, srcPlotW);
    const visMaxX = clamp(Math.max(rawMinX, rawMaxX), 0, srcPlotW);
    const visMinY = clamp(Math.min(rawMinY, rawMaxY), 0, srcPlotH);
    const visMaxY = clamp(Math.max(rawMinY, rawMaxY), 0, srcPlotH);

    const spanW = Math.max(visMaxX - visMinX, srcPlotW * 0.18);
    const spanH = Math.max(visMaxY - visMinY, srcPlotH * 0.18);

    // Tambah margin konteks ~22% di sekeliling Trade Plan agar struktur candle sebelum entry tetap terbaca
    const contextRatio = 0.22;
    const padW = Math.max(spanW * contextRatio, srcPlotW * 0.06);
    const padH = Math.max(spanH * contextRatio, srcPlotH * 0.08);

    const paddedMinX = clamp(visMinX - padW, 0, srcPlotW);
    const paddedMaxX = clamp(visMaxX + padW, 0, srcPlotW);
    const paddedMinY = clamp(visMinY - padH, 0, srcPlotH);
    const paddedMaxY = clamp(visMaxY + padH, 0, srcPlotH);

    const paddedW = Math.max(1, paddedMaxX - paddedMinX);
    const paddedH = Math.max(1, paddedMaxY - paddedMinY);

    // Kunci rasio aspek tujuan secara isotropik yang merangkum seluruh area ber-margin
    baseW = Math.max(paddedW, paddedH * safeAspect);
    baseH = baseW / safeAspect;

    if (baseW > srcPlotW) {
      baseW = srcPlotW;
      baseH = baseW / safeAspect;
    }
    if (baseH > srcPlotH) {
      baseH = srcPlotH;
      baseW = baseH * safeAspect;
    }

    centerX = (paddedMinX + paddedMaxX) / 2;
    centerY = (paddedMinY + paddedMaxY) / 2;
  } else {
    // Fallback: 0 plan aktif atau seluruh plan berada di luar viewport saat ini -> fokus ke ujung kanan (candle terbaru)
    offScreenFallback = Boolean(pb && !pb.visibleInViewport);

    baseH = srcPlotH;
    baseW = baseH * safeAspect;
    if (baseW > srcPlotW) {
      baseW = srcPlotW;
      baseH = baseW / safeAspect;
    }

    centerX = srcPlotW - baseW / 2;
    centerY = srcPlotH / 2;
  }

  // Terapkan zoom manual dengan batas aman agar tidak terlalu sempit atau melewati batas plot
  const minCropW = Math.min(srcPlotW, Math.max(80 * scaleX, srcPlotW * 0.15));
  let cropW = clamp(baseW / zoom, minCropW, srcPlotW);
  let cropH = cropW / safeAspect;

  if (cropH > srcPlotH) {
    cropH = srcPlotH;
    cropW = cropH * safeAspect;
  }
  if (cropW > srcPlotW) {
    cropW = srcPlotW;
    cropH = cropW / safeAspect;
  }

  const desiredCenterX = centerX + panX * scaleX;
  const desiredCenterY = centerY + panY * scaleY;

  const clampedCenterX = clamp(desiredCenterX, cropW / 2, Math.max(cropW / 2, srcPlotW - cropW / 2));
  const clampedCenterY = clamp(desiredCenterY, cropH / 2, Math.max(cropH / 2, srcPlotH - cropH / 2));

  const cropX = Math.round(clamp(clampedCenterX - cropW / 2, 0, Math.max(0, srcPlotW - cropW)));
  const cropY = Math.round(clamp(clampedCenterY - cropH / 2, 0, Math.max(0, srcPlotH - cropH)));

  const appliedPanX = Math.round((clampedCenterX - centerX) / scaleX);
  const appliedPanY = Math.round((clampedCenterY - centerY) / scaleY);

  return {
    cropMode,
    cropX,
    cropY,
    cropW: Math.max(1, Math.round(cropW)),
    cropH: Math.max(1, Math.round(cropH)),
    srcPlotW,
    srcPlotH,
    srcPriceAxisW,
    srcTimeAxisH,
    scaleX,
    scaleY,
    appliedPanX,
    appliedPanY,
    offScreenFallback,
    isManualAdjusted: manualAdjusted,
  };
}

/**
 * Menggambar hasil potongan chart ke kanvas tujuan dengan 4-region axis stitching:
 * - Mode 'full-chart': memuat seluruh kanvas sumber secara proporsional (tanpa memotong atau mendistorsi candle).
 * - Mode 'auto-plan': memotong plot & menyambung sumbu harga kanan + sumbu waktu bawah sejajar 1:1.
 */
export function drawCroppedChartWithAxes(
  ctx: CanvasRenderingContext2D | any,
  sourceCanvas: any,
  destRect: CropDestRect,
  cropResult: ComputedCropResult,
  scale: number,
  axisDividerColor?: string
): void {
  const { x: destX, y: destY, width: destW, height: destH } = destRect;
  if (destW <= 0 || destH <= 0 || !sourceCanvas) return;

  if (cropResult.cropMode === 'full-chart') {
    const srcW = Math.max(1, Number(sourceCanvas.width) || cropResult.srcPlotW + cropResult.srcPriceAxisW);
    const srcH = Math.max(1, Number(sourceCanvas.height) || cropResult.srcPlotH + cropResult.srcTimeAxisH);
    const fitScale = Math.min(destW / srcW, destH / srcH);
    const drawW = Math.round(srcW * fitScale);
    const drawH = Math.round(srcH * fitScale);
    const drawX = Math.round(destX + (destW - drawW) / 2);
    const drawY = Math.round(destY + (destH - drawH) / 2);
    ctx.drawImage(sourceCanvas, drawX, drawY, drawW, drawH);
    return;
  }

  const {
    cropX,
    cropY,
    cropW,
    cropH,
    srcPlotW,
    srcPlotH,
    srcPriceAxisW,
    srcTimeAxisH,
  } = cropResult;

  const {
    destPlotW,
    destPlotH,
    destPriceAxisW,
    destTimeAxisH,
  } = resolveDestPlotMetrics(destW, destH, srcPriceAxisW, srcTimeAxisH, scale);

  // 1. Regio Plot Utama (Candlestick + Garis Trade Plan)
  ctx.drawImage(
    sourceCanvas,
    cropX,
    cropY,
    cropW,
    cropH,
    destX,
    destY,
    destPlotW,
    destPlotH
  );

  // 2. Regio Sumbu Harga Kanan (sejajar vertikal 1:1 dengan Entry/SL/TP & price badges)
  if (srcPriceAxisW > 0 && destPriceAxisW > 0) {
    ctx.drawImage(
      sourceCanvas,
      srcPlotW,
      cropY,
      srcPriceAxisW,
      cropH,
      destX + destPlotW,
      destY,
      destPriceAxisW,
      destPlotH
    );
  }

  // 3. Regio Sumbu Waktu Bawah (sejajar horizontal 1:1 dengan candle)
  if (srcTimeAxisH > 0 && destTimeAxisH > 0) {
    ctx.drawImage(
      sourceCanvas,
      cropX,
      srcPlotH,
      cropW,
      srcTimeAxisH,
      destX,
      destY + destPlotH,
      destPlotW,
      destTimeAxisH
    );
  }

  // 4. Regio Sudut Kanan-Bawah
  if (srcPriceAxisW > 0 && srcTimeAxisH > 0 && destPriceAxisW > 0 && destTimeAxisH > 0) {
    ctx.drawImage(
      sourceCanvas,
      srcPlotW,
      srcPlotH,
      srcPriceAxisW,
      srcTimeAxisH,
      destX + destPlotW,
      destY + destPlotH,
      destPriceAxisW,
      destTimeAxisH
    );
  }

  // Garis pemisah tipis antara plot dan sumbu agar rapi
  if (axisDividerColor && (destPriceAxisW > 0 || destTimeAxisH > 0)) {
    ctx.save();
    ctx.strokeStyle = axisDividerColor;
    ctx.lineWidth = Math.max(1, Math.round(scale));
    ctx.beginPath();
    if (destPriceAxisW > 0) {
      ctx.moveTo(destX + destPlotW, destY);
      ctx.lineTo(destX + destPlotW, destY + destH);
    }
    if (destTimeAxisH > 0) {
      ctx.moveTo(destX, destY + destPlotH);
      ctx.lineTo(destX + destW, destY + destPlotH);
    }
    ctx.stroke();
    ctx.restore();
  }
}

export interface LiveSnapshotGeometryDeps {
  getContainerSize: () => { width: number; height: number } | null;
  getPlotMetrics: () => {
    offsetLeft: number;
    offsetTop: number;
    plotWidth: number;
    plotHeight: number;
    timeAxisHeight: number;
  } | null;
  getTimeX: (time: number) => number | null;
  getPriceY: (price: number) => number | null;
  getPlanDrawingIds: (planId: string) => string[];
  getActiveDrawings: () => any[];
}

/**
 * Mengekstrak geometri area plot, sumbu harga/waktu, dan bounding box Trade Plan aktif
 * secara read-only tanpa mengubah viewport chart live.
 */
export function extractLiveChartSnapshotGeometry(
  targetPlan: (ParsedTradingPlan & { id?: string }) | null | undefined,
  deps: LiveSnapshotGeometryDeps
): SnapshotChartGeometry | null {
  const containerSize = deps.getContainerSize();
  const metrics = deps.getPlotMetrics();
  if (!containerSize && !metrics) return null;

  const containerWidth = containerSize && containerSize.width > 0 ? containerSize.width : 1280;
  const containerHeight = containerSize && containerSize.height > 0 ? containerSize.height : 720;

  const plotOffsetLeft = metrics ? metrics.offsetLeft : 0;
  const plotOffsetTop = metrics ? metrics.offsetTop : 0;
  const plotWidth = metrics ? Math.max(1, metrics.plotWidth) : Math.max(1, containerWidth - 68);
  const plotHeight = metrics ? Math.max(1, metrics.plotHeight) : Math.max(1, containerHeight - 26);
  const timeAxisHeight = metrics
    ? metrics.timeAxisHeight
    : Math.max(0, containerHeight - plotHeight);
  // Karena `containerWidth` merepresentasikan dimensi sel aktif (bukan seluruh workspace multi-chart),
  // lebar sumbu harga kanan dihitung langsung dari selisih lebar sel terhadap area plot.
  const priceAxisWidth = Math.max(0, containerWidth - plotWidth);

  if (!targetPlan) {
    return {
      containerWidth,
      containerHeight,
      plotOffsetLeft,
      plotOffsetTop,
      plotWidth,
      plotHeight,
      priceAxisWidth,
      timeAxisHeight,
      planBounds: null,
    };
  }

  const planId = targetPlan.id || '';
  const drawingIdSet = new Set(planId ? deps.getPlanDrawingIds(planId) : []);
  const liveDrawings = deps.getActiveDrawings() || [];
  const planDrawings = liveDrawings.filter(
    (d) => d && (drawingIdSet.has(d.id) || (planId && d.metadata?.planId === planId))
  );

  const xCoords: number[] = [];
  const yCoords: number[] = [];
  let hadUnmappedPrice = false;

  for (const d of planDrawings) {
    if (!Array.isArray(d.anchors)) continue;
    for (const anchor of d.anchors) {
      if (typeof anchor?.time === 'number' && Number.isFinite(anchor.time)) {
        const x = deps.getTimeX(anchor.time);
        if (typeof x === 'number' && Number.isFinite(x)) {
          xCoords.push(plotOffsetLeft + x);
        }
      }
      if (typeof anchor?.price === 'number' && Number.isFinite(anchor.price)) {
        const y = deps.getPriceY(anchor.price);
        if (typeof y === 'number' && Number.isFinite(y)) {
          yCoords.push(y);
        } else {
          hadUnmappedPrice = true;
        }
      }
    }
  }

  // Lengkapi koordinat vertikal dari level harga ParsedTradingPlan (Entry, E1/E2, SL, TP, Context Zone)
  const planPrices: number[] = [];
  if (typeof targetPlan.entry === 'number' && Number.isFinite(targetPlan.entry)) {
    planPrices.push(targetPlan.entry);
  }
  if (Array.isArray(targetPlan.entries)) {
    for (const e of targetPlan.entries) {
      if (typeof e?.price === 'number' && Number.isFinite(e.price)) {
        planPrices.push(e.price);
      }
    }
  }
  if (typeof targetPlan.stopLoss === 'number' && Number.isFinite(targetPlan.stopLoss)) {
    planPrices.push(targetPlan.stopLoss);
  }
  if (Array.isArray(targetPlan.targets)) {
    for (const t of targetPlan.targets) {
      if (typeof t?.price === 'number' && Number.isFinite(t.price)) {
        planPrices.push(t.price);
      }
    }
  }
  if (Array.isArray(targetPlan.contextZones)) {
    for (const z of targetPlan.contextZones) {
      if (typeof z?.low === 'number' && Number.isFinite(z.low)) planPrices.push(z.low);
      if (typeof z?.high === 'number' && Number.isFinite(z.high)) planPrices.push(z.high);
    }
  }

  for (const price of planPrices) {
    const y = deps.getPriceY(price);
    if (typeof y === 'number' && Number.isFinite(y)) {
      yCoords.push(y);
    } else {
      hadUnmappedPrice = true;
    }
  }

  const hasXBounds = xCoords.length > 0;
  const hasYBounds = yCoords.length > 0;

  const minX = hasXBounds ? Math.min(...xCoords) : plotOffsetLeft;
  const maxX = hasXBounds ? Math.max(...xCoords) : plotOffsetLeft + plotWidth;
  const minY = hasYBounds ? Math.min(...yCoords) : plotOffsetTop;
  const maxY = hasYBounds ? Math.max(...yCoords) : plotOffsetTop + plotHeight;

  const plotRight = plotOffsetLeft + plotWidth;
  const plotBottom = plotOffsetTop + plotHeight;

  const xIntersects = !hasXBounds || (maxX >= plotOffsetLeft && minX <= plotRight);
  const yIntersects = hasYBounds && maxY >= plotOffsetTop && minY <= plotBottom;
  const visibleInViewport = xIntersects && yIntersects;

  const partiallyVisible =
    visibleInViewport &&
    (hadUnmappedPrice ||
      (hasXBounds && (minX < plotOffsetLeft || maxX > plotRight)) ||
      (hasYBounds && (minY < plotOffsetTop || maxY > plotBottom)));

  return {
    containerWidth,
    containerHeight,
    plotOffsetLeft,
    plotOffsetTop,
    plotWidth,
    plotHeight,
    priceAxisWidth,
    timeAxisHeight,
    planBounds: {
      minX,
      maxX,
      minY,
      maxY,
      hasXBounds,
      hasYBounds,
      visibleInViewport,
      partiallyVisible,
    },
  };
}

/**
 * Mengambil geometri snapshot dari singleton `priceScaleOverlayController` & `chartDrawingController`.
 */
export function resolveLiveChartSnapshotGeometry(
  targetPlan?: (ParsedTradingPlan & { id?: string }) | null
): SnapshotChartGeometry | null {
  return extractLiveChartSnapshotGeometry(targetPlan, {
    getContainerSize: () => priceScaleOverlayController.getContainerSize(),
    getPlotMetrics: () => priceScaleOverlayController.getPlotMetrics(),
    getTimeX: (t) => priceScaleOverlayController.getTimeX(t),
    getPriceY: (p) => priceScaleOverlayController.getPriceY(p),
    getPlanDrawingIds: (pid) => chartDrawingController.planLifecycle.getPlanDrawingIds(pid),
    getActiveDrawings: () => chartDrawingController.getSnapshot().activeDrawings || [],
  });
}
