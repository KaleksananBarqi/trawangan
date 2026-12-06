import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMobileCropRect,
  resolveDestPlotMetrics,
  extractLiveChartSnapshotGeometry,
  isManualCropAdjusted,
  type SnapshotChartGeometry
} from '../src/lib/services/mobileSnapshotCrop';
import {
  calculateCompositeDimensions,
  compositeSnapshot,
  resolveMobileSnapshotCropInfo,
  SNAPSHOT_MOBILE_LOGICAL_WIDTH,
  SNAPSHOT_MOBILE_STORY_HEIGHT,
  type SnapshotOptions
} from '../src/lib/services/chartSnapshotService';
import { measureThesisOverlayLayout } from '../src/lib/services/thesisOverlayEngine';
import { THEME_PRESETS } from '../src/lib/constants/themes';
import { DEFAULT_APP_SETTINGS, resolveAppSettings } from '../src/lib/constants/defaults';
import type { ParsedTradingPlan } from '../src/lib/services/planParserService';

function createMockCanvas(width = 1600, height = 900): any {
  const drawCalls: string[] = [];
  const textsDrawn: string[] = [];
  const ctx: any = {
    save: () => drawCalls.push('save'),
    restore: () => drawCalls.push('restore'),
    beginPath: () => drawCalls.push('beginPath'),
    closePath: () => drawCalls.push('closePath'),
    moveTo: (x: number, y: number) => drawCalls.push(`moveTo(${x},${y})`),
    lineTo: (x: number, y: number) => drawCalls.push(`lineTo(${x},${y})`),
    arc: () => drawCalls.push('arc'),
    arcTo: () => drawCalls.push('arcTo'),
    roundRect: () => drawCalls.push('roundRect'),
    rect: () => drawCalls.push('rect'),
    fill: () => drawCalls.push('fill'),
    stroke: () => drawCalls.push('stroke'),
    clip: () => drawCalls.push('clip'),
    fillRect: () => drawCalls.push('fillRect'),
    strokeRect: () => drawCalls.push('strokeRect'),
    fillText: (text: string) => {
      textsDrawn.push(text);
      drawCalls.push(`fillText(${text})`);
    },
    strokeText: (text: string) => drawCalls.push(`strokeText(${text})`),
    drawImage: (_img: any, ...args: number[]) => drawCalls.push(`drawImage(${args.join(',')})`),
    measureText: (text: string) => ({ width: text.length * 7 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    translate: () => {},
    rotate: () => {},
    setLineDash: () => {},
    fillStyle: '#000',
    strokeStyle: '#fff',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
  };
  return {
    width,
    height,
    getContext: () => ctx,
    getDrawCalls: () => drawCalls,
    getTextsDrawn: () => textsDrawn,
    toDataURL: () => 'data:image/png;base64,mock',
    toBlob: (cb: (b: Blob | null) => void) => cb(new Blob(['mock'], { type: 'image/png' })),
  };
}

function createSampleLongPlan(): ParsedTradingPlan & { id: string } {
  return {
    id: 'plan-mobile-1',
    symbol: 'BTCUSDT',
    bias: 'bullish',
    entry: 65000,
    entries: [
      { id: 'e1', label: 'E1', price: 65400, weight: 0.4, style: 'aggressive' },
      { id: 'e2', label: 'E2', price: 64600, weight: 0.6, style: 'moderate' }
    ],
    stopLoss: 63200,
    targets: [
      { id: 'tp1', label: 'TP1', price: 67500, rMultiple: 1.39, rMultipleByEntry: { e1: 0.95 }, reason: '[FAKTA] Swing high H4 sebelumnya dan supply minor.' },
      { id: 'tp2', label: 'TP2', price: 70200, rMultiple: 2.89, rMultipleByEntry: { e1: 2.18 }, reason: '[INFERENSI] Likuiditas equal highs mingguan.' }
    ],
    riskAmount: 1800,
    riskPercent: 1.5,
    confluenceScore: { score: 4, max: 5 },
    confluenceItems: [
      { id: 'c1', title: 'MSS Bullish H4', scoreDelta: 1, passed: true, detail: '[FAKTA] Break of structure valid dengan volume tinggi.' },
      { id: 'c2', title: 'Diskon Fibonacci OTE', scoreDelta: 1, passed: true, detail: '[FAKTA] Zona 0.618 - 0.786 selaras dengan FVG H1.' },
      { id: 'c3', title: 'Likuiditas Sesi London', scoreDelta: 1, passed: true },
      { id: 'c4', title: 'DXY Melemah', scoreDelta: 1, passed: true }
    ],
    reasons: {
      entry: '[FAKTA] Retrace ke demand H1 TF 1H setelah sweep likuiditas Asia.',
      stopLoss: '[INFERENSI] Di bawah swing low struktural 63.200.'
    },
    contextZones: [
      { label: 'FVG H1', low: 64500, high: 65100, polarity: 'bull' }
    ],
    tradeThesis:
      '[FAKTA] Struktur pasar H4 membentuk Higher Low setelah menyapu likuiditas di 63.400. ' +
      '[INFERENSI] Akumulasi institusional terlihat di area FVG H1 dan OB M15 sehingga peluang ekspansi menuju 70.200 sangat terbuka. ' +
      '[SPEKULASI] Jika CPI AS mendukung pelemahan DXY, reli lanjutan dapat terjadi dalam 2-3 sesi ke depan tanpa retest ulang.',
    conclusion: {
      probability: 'Tinggi (A)',
      invalidationScenario: 'Candle H4 close penuh di bawah 63.200 membatalkan seluruh skenario bullish.',
      probabilityNotes: '[INFERENSI] Perhatikan volatilitas pembukaan pasar NY.'
    },
    setupStatus: 'SIAP PANTAU',
    rawText: '',
    validation: { valid: true, errors: [], warnings: [] }
  };
}

function createSampleGeometry(overrides?: Partial<SnapshotChartGeometry>): SnapshotChartGeometry {
  return {
    containerWidth: 1600,
    containerHeight: 900,
    plotOffsetLeft: 0,
    plotOffsetTop: 0,
    plotWidth: 1500,
    plotHeight: 860,
    priceAxisWidth: 100,
    timeAxisHeight: 40,
    planBounds: {
      minX: 650,
      maxX: 1150,
      minY: 200,
      maxY: 620,
      hasXBounds: true,
      hasYBounds: true,
      visibleInViewport: true,
      partiallyVisible: false,
    },
    ...overrides,
  };
}

test('Mobile Share Mode: Auto-Crop, Kompositor Portrait, Mode Ringkas 9:16, dan Tema', async (t) => {
  await t.test('1. computeMobileCropRect: membidik Trade Plan + margin konteks dan mengunci rasio aspek isotropik', () => {
    const geom = createSampleGeometry();
    const targetAspect = 0.8; // ~4:5 portrait
    const crop = computeMobileCropRect(1600, 900, targetAspect, 'auto-plan', geom);

    assert.strictEqual(crop.offScreenFallback, false);
    assert.strictEqual(crop.isManualAdjusted, false);
    assert.ok(crop.cropX >= 0 && crop.cropX + crop.cropW <= crop.srcPlotW);
    assert.ok(crop.cropY >= 0 && crop.cropY + crop.cropH <= crop.srcPlotH);
    // Rasio aspek plot tetap terkunci mendekati targetAspect agar candlestick tidak terdistorsi
    const actualAspect = crop.cropW / crop.cropH;
    assert.ok(Math.abs(actualAspect - targetAspect) < 0.03, `Aspek aktual ${actualAspect} harus dekat dengan ${targetAspect}`);
    // Area crop harus merangkum bounding box plan (650..1150, 200..620)
    assert.ok(crop.cropX <= 650, 'cropX harus menyertakan sisi kiri plan + margin');
    assert.ok(crop.cropX + crop.cropW >= 1150, 'cropX+cropW harus menyertakan sisi kanan plan + margin');
  });

  await t.test('2. computeMobileCropRect: 0 plan & off-screen plan fallback ke ujung kanan (candle terbaru)', () => {
    // A. 0 plan (planBounds null)
    const noPlanGeom = createSampleGeometry({ planBounds: null });
    const noPlanCrop = computeMobileCropRect(1600, 900, 0.8, 'auto-plan', noPlanGeom);
    assert.strictEqual(noPlanCrop.offScreenFallback, false);
    assert.strictEqual(noPlanCrop.cropX + noPlanCrop.cropW, noPlanCrop.srcPlotW, 'Fokus harus menempel ke kanan (candle terbaru)');

    // B. Off-screen plan
    const offScreenGeom = createSampleGeometry({
      planBounds: {
        minX: -500,
        maxX: -100,
        minY: 200,
        maxY: 500,
        hasXBounds: true,
        hasYBounds: true,
        visibleInViewport: false,
        partiallyVisible: false,
      }
    });
    const offScreenCrop = computeMobileCropRect(1600, 900, 0.8, 'auto-plan', offScreenGeom);
    assert.strictEqual(offScreenCrop.offScreenFallback, true);
    assert.strictEqual(offScreenCrop.cropX + offScreenCrop.cropW, offScreenCrop.srcPlotW);
  });

  await t.test('3. computeMobileCropRect: mode full-chart & transformasi pan/zoom manual ter-clamp aman', () => {
    const geom = createSampleGeometry();
    const fullCrop = computeMobileCropRect(1600, 900, 0.8, 'full-chart', geom);
    assert.strictEqual(fullCrop.cropX, 0);
    assert.strictEqual(fullCrop.cropY, 0);
    assert.strictEqual(fullCrop.cropW, fullCrop.srcPlotW);
    assert.strictEqual(fullCrop.cropH, fullCrop.srcPlotH);
    assert.strictEqual(fullCrop.offScreenFallback, false);

    // Pan ekstrem & zoom 2x tetap ter-clamp di dalam area plot
    const manualCrop = computeMobileCropRect(1600, 900, 0.8, 'auto-plan', geom, {
      panX: 5000,
      panY: -5000,
      zoom: 2.0,
    });
    assert.strictEqual(manualCrop.isManualAdjusted, true);
    assert.ok(manualCrop.cropX >= 0 && manualCrop.cropX + manualCrop.cropW <= manualCrop.srcPlotW);
    assert.ok(manualCrop.cropY >= 0 && manualCrop.cropY + manualCrop.cropH <= manualCrop.srcPlotH);
  });

  await t.test('4. calculateCompositeDimensions: Mobile basis 540px -> 1080px @2x dan 1080x1920 pada mode 9:16', () => {
    const plan = createSampleLongPlan();

    // A. 1x Story 9:16 -> 540 x 960
    const dim1x = calculateCompositeDimensions(1600, 900, {
      orientation: 'mobile',
      mobileAspect: 'story-9-16',
      scaleMultiplier: 1,
      tradingPlan: plan,
      metadata: { symbol: 'BTCUSDT', timeframe: '1H', providerId: 'binance' }
    });
    assert.strictEqual(dim1x.width, SNAPSHOT_MOBILE_LOGICAL_WIDTH);
    assert.strictEqual(dim1x.height, SNAPSHOT_MOBILE_STORY_HEIGHT);

    // B. 2x Story 9:16 -> 1080 x 1920 (Full HD Story)
    const dim2xStory = calculateCompositeDimensions(1600, 900, {
      orientation: 'mobile',
      mobileAspect: 'story-9-16',
      scaleMultiplier: 2,
      tradingPlan: plan,
      metadata: { symbol: 'BTCUSDT', timeframe: '1H', providerId: 'binance' }
    });
    assert.strictEqual(dim2xStory.width, 1080);
    assert.strictEqual(dim2xStory.height, 1920);
    assert.ok(dim2xStory.chartHeight > 1000 && dim2xStory.chartHeight < 1120, 'Area chart ~55% tinggi 9:16');
    assert.ok((dim2xStory.panelHeight ?? 0) > 500, 'Area thesis tersedia di bawah chart');

    // C. 2x Adaptif Full -> lebar 1080, tinggi dinamis memanjang melebihi 4:5 chart
    const dim2xAdaptive = calculateCompositeDimensions(1600, 900, {
      orientation: 'mobile',
      mobileAspect: 'adaptive',
      scaleMultiplier: 2,
      tradingPlan: plan,
      metadata: { symbol: 'BTCUSDT', timeframe: '1H', providerId: 'binance' }
    });
    assert.strictEqual(dim2xAdaptive.width, 1080);
    // Lebar konten = (540 - 32) * 2 = 1016, tinggi chart 4:5 = 1270
    assert.strictEqual(dim2xAdaptive.chartWidth, 1016);
    assert.strictEqual(dim2xAdaptive.chartHeight, 1270);
    assert.ok(dim2xAdaptive.height > dim2xAdaptive.chartHeight + dim2xAdaptive.attributionHeight);

    // D. Mode Clean -> tanpa padding & tanpa attribution bar
    const dimClean = calculateCompositeDimensions(1600, 900, {
      mode: 'clean',
      orientation: 'mobile',
      mobileAspect: 'story-9-16',
      scaleMultiplier: 2,
      tradingPlan: plan,
      metadata: { symbol: 'BTCUSDT', timeframe: '1H', providerId: 'binance' }
    });
    assert.strictEqual(dimClean.width, 1080);
    assert.strictEqual(dimClean.height, 1920);
    assert.strictEqual(dimClean.chartX, 0);
    assert.strictEqual(dimClean.attributionHeight, 0);
  });

  await t.test('5. thesisOverlayEngine: compactEssential + maxHeight menjamin outerBox.h <= maxHeight dan mempertahankan Entry/SL/TP', () => {
    const plan = createSampleLongPlan();
    const maxAllowedH = 310;
    const layout = measureThesisOverlayLayout(plan, {
      variant: 'side-panel',
      x: 0,
      y: 0,
      width: 508,
      height: maxAllowedH,
      maxHeight: maxAllowedH,
      compactEssential: true,
      coordsAreScaled: true,
      themeConfig: THEME_PRESETS.signature
    });

    assert.ok(layout.outerBox.h <= maxAllowedH, `Tinggi ${layout.outerBox.h} tidak boleh melebihi batas ${maxAllowedH}`);
    assert.strictEqual(layout.confluenceBlock, undefined, 'Mode ringkas tidak menampilkan breakdown konfluensi');
    assert.strictEqual(layout.riskBlock, undefined, 'Mode ringkas tidak menampilkan risk footer');
    assert.ok(layout.entryBlock.entryPills.length === 2, 'Dual-Entry E1/E2 tetap dipertahankan');
    assert.ok(layout.invalidationBlock.slPriceText.length > 0, 'Stop Loss tetap dipertahankan');
    assert.ok((layout.targetsBlock?.items.length ?? 0) === 2, 'Seluruh TP tetap dipertahankan');
    if (layout.tradeThesisBox) {
      const lastLine = layout.tradeThesisBox.contentBlock.lines.at(-1);
      const hasEllipsis = lastLine?.tokens.some((tok) => tok.text === '…');
      assert.ok(hasEllipsis || layout.outerBox.h <= maxAllowedH, 'Trade Thesis dipotong rapi dengan elipsis bila melebihi ruang');
    }
  });

  await t.test('6. compositeSnapshot Mobile: merender 4-region chart + 2-row attribution di tema Gelap (Signature) & Terang (Warta Abang)', () => {
    const plan = createSampleLongPlan();
    const srcCanvas = createMockCanvas(1600, 900);
    const geom = createSampleGeometry();

    for (const preset of [THEME_PRESETS.signature, THEME_PRESETS.red_folder]) {
      const targetCanvas = createMockCanvas(100, 100);
      const opts: SnapshotOptions = {
        mode: 'branded',
        orientation: 'mobile',
        mobileAspect: 'story-9-16',
        mobileCropMode: 'auto-plan',
        mobileShowThesis: true,
        scaleMultiplier: 2,
        includePrice: true,
        includeTimestamp: true,
        chartGeometry: geom,
        tradingPlan: plan,
        activePlans: [plan],
        themeConfig: preset,
        userProfile: { username: 'Arthex', handle: 'arthex1204' },
        metadata: {
          symbol: 'BTCUSDT',
          timeframe: '1H',
          providerId: 'binance',
          lastPrice: 65120.5,
          timezone: 'Asia/Jakarta',
          timestamp: Date.UTC(2026, 11, 6, 14, 0, 0)
        }
      };

      const result = compositeSnapshot(srcCanvas, opts, targetCanvas);
      assert.strictEqual(result.width, 1080);
      assert.strictEqual(result.height, 1920);

      const texts = result.getTextsDrawn();
      assert.ok(texts.includes('trawangan'), `Logo teks 'trawangan' harus tergambar pada tema ${preset.id}`);
      assert.ok(texts.some((txt: string) => txt.includes('BTCUSDT')), 'Simbol instrumen harus muncul di baris 1 attribution');
      assert.ok(texts.some((txt: string) => txt.includes('Arthex')), 'Profil trader harus muncul di baris 2 attribution');

      const cropInfo = resolveMobileSnapshotCropInfo(1600, 900, opts);
      assert.strictEqual(cropInfo.cropResult.offScreenFallback, false);
      const destMetrics = resolveDestPlotMetrics(
        cropInfo.dim.chartWidth,
        cropInfo.dim.chartHeight,
        cropInfo.cropResult.srcPriceAxisW,
        cropInfo.cropResult.srcTimeAxisH,
        2
      );
      assert.ok(destMetrics.destPriceAxisW > 0 && destMetrics.destTimeAxisH > 0);
    }
  });

  await t.test('7. DEFAULT_APP_SETTINGS & resolveAppSettings: menyimpan dan menormalkan preferensi Mobile Share Mode', () => {
    assert.strictEqual(DEFAULT_APP_SETTINGS.snapshotOrientation, 'desktop');
    assert.strictEqual(DEFAULT_APP_SETTINGS.snapshotMobileAspect, 'adaptive');
    assert.strictEqual(DEFAULT_APP_SETTINGS.snapshotMobileCropMode, 'auto-plan');
    assert.strictEqual(DEFAULT_APP_SETTINGS.snapshotMobileShowThesis, true);

    const custom = resolveAppSettings({
      snapshotOrientation: 'mobile',
      snapshotMobileAspect: 'story-9-16',
      snapshotMobileCropMode: 'full-chart',
      snapshotMobileShowThesis: false,
    });
    assert.strictEqual(custom.snapshotOrientation, 'mobile');
    assert.strictEqual(custom.snapshotMobileAspect, 'story-9-16');
    assert.strictEqual(custom.snapshotMobileCropMode, 'full-chart');
    assert.strictEqual(custom.snapshotMobileShowThesis, false);

    const invalidFallback = resolveAppSettings({
      snapshotOrientation: 'invalid' as any,
      snapshotMobileAspect: 'invalid' as any,
      snapshotMobileCropMode: 'invalid' as any,
    });
    assert.strictEqual(invalidFallback.snapshotOrientation, 'desktop');
    assert.strictEqual(invalidFallback.snapshotMobileAspect, 'adaptive');
    assert.strictEqual(invalidFallback.snapshotMobileCropMode, 'auto-plan');
  });

  await t.test('8. Multi-Chart Active Cell Geometry: extractLiveChartSnapshotGeometry menjaga lebar sumbu harga sel aktif dan offset non-nol', () => {
    const plan = createSampleLongPlan();
    // Simulasi sel kanan-bawah pada layout grid 2x2 (offset 800, 450, ukuran sel aktif 800x450)
    const geom = extractLiveChartSnapshotGeometry(plan, {
      getContainerSize: () => ({ width: 800, height: 450 }),
      getPlotMetrics: () => ({
        offsetLeft: 800,
        offsetTop: 450,
        plotWidth: 732,
        plotHeight: 424,
        timeAxisHeight: 26,
      }),
      getTimeX: (t) => (t === 100 ? 250 : 520),
      getPriceY: (p) => (p > 66000 ? 520 : 760),
      getPlanDrawingIds: () => ['d-1'],
      getActiveDrawings: () => [
        {
          id: 'd-1',
          anchors: [
            { time: 100, price: 65000 },
            { time: 200, price: 70200 },
          ],
        },
      ],
    });

    assert.ok(geom, 'Geometri sel aktif harus dihasilkan');
    assert.strictEqual(geom!.containerWidth, 800);
    assert.strictEqual(geom!.priceAxisWidth, 68, 'priceAxisWidth harus dihitung dari lebar sel aktif (800 - 732)');
    assert.strictEqual(geom!.timeAxisHeight, 26);
    assert.strictEqual(geom!.planBounds?.visibleInViewport, true);

    const crop = computeMobileCropRect(800, 450, 0.8, 'auto-plan', geom);
    assert.strictEqual(crop.srcPriceAxisW, 68);
    assert.strictEqual(crop.srcTimeAxisH, 26);
    assert.strictEqual(crop.offScreenFallback, false);
    assert.ok(crop.cropX >= 0 && crop.cropX + crop.cropW <= crop.srcPlotW);
  });

  await t.test('9. appliedPanX/Y & isManualCropAdjusted: mencegah dead zone saat pan melewati tepi plot', () => {
    const geom = createSampleGeometry();
    const crop = computeMobileCropRect(1600, 900, 0.8, 'auto-plan', geom, {
      panX: 99999,
      panY: -99999,
      zoom: 1.5,
    });
    assert.ok(crop.appliedPanX < 99999, 'appliedPanX harus ter-clamp ke batas maksimum plot');
    assert.ok(crop.appliedPanY > -99999, 'appliedPanY harus ter-clamp ke batas minimum plot');
    assert.strictEqual(isManualCropAdjusted({ panX: 0, panY: 0, zoom: 1 }), false);
    assert.strictEqual(isManualCropAdjusted({ panX: crop.appliedPanX, panY: crop.appliedPanY, zoom: 1.5 }), true);
  });

  await t.test('10. Elipsis & 9:16 Overflow Guard: elipsis tetap muat di maxWidth dan panel 9:16 memakai measureCtx tanpa meluap', () => {
    const plan = createSampleLongPlan();
    const srcCanvas = createMockCanvas(1600, 900);
    const wideMeasureCanvas = createMockCanvas(1080, 1920);
    const wideCtx = wideMeasureCanvas.getContext('2d');
    // Simulasi metrik font yang lebih lebar sehingga full thesis melebihi 38% tinggi 9:16
    wideCtx.measureText = (text: string) => ({ width: text.length * 14 });

    const maxAllowedH = 310;
    const layout = measureThesisOverlayLayout(plan, {
      variant: 'side-panel',
      x: 0,
      y: 0,
      width: 508,
      height: maxAllowedH,
      maxHeight: maxAllowedH,
      compactEssential: true,
      coordsAreScaled: true,
      themeConfig: THEME_PRESETS.signature,
      measureCtx: wideCtx,
    });

    assert.ok(layout.outerBox.h <= maxAllowedH);
    if (layout.tradeThesisBox) {
      const lastLine = layout.tradeThesisBox.contentBlock.lines.at(-1);
      const lastToken = lastLine?.tokens.at(-1);
      assert.ok(
        !lastToken || lastToken.x + lastToken.w <= layout.contentLeft + layout.contentW,
        'Token elipsis tidak boleh meluber melewati batas kanan box'
      );
    }

    const result = compositeSnapshot(
      srcCanvas,
      {
        mode: 'branded',
        orientation: 'mobile',
        mobileAspect: 'story-9-16',
        mobileCropMode: 'auto-plan',
        mobileShowThesis: true,
        scaleMultiplier: 2,
        chartGeometry: createSampleGeometry(),
        tradingPlan: plan,
        activePlans: [plan],
        themeConfig: THEME_PRESETS.signature,
        metadata: { symbol: 'BTCUSDT', timeframe: '1H', providerId: 'binance', lastPrice: 65000 },
      },
      wideMeasureCanvas
    );

    assert.strictEqual(result.width, 1080);
    assert.strictEqual(result.height, 1920);
    // Saat measureCtx menghasilkan teks lebar, mode 9:16 harus otomatis beralih ke compactEssential (tanpa KONFLUENSI)
    const texts: string[] = result.getTextsDrawn();
    assert.ok(!texts.some((t) => t.includes('KONFLUENSI')), 'Mode 9:16 harus merampingkan thesis saat penuh tidak muat berdasarkan measureCtx');
  });
});
