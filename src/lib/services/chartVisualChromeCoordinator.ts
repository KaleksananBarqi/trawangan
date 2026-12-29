/**
 * Koordinator visual chrome kanvas WebGL2 Vela (tema, palet kustom, latar kustom,
 * guard hollow candle, guard kontras statusline OHLC, dan sinkronisasi patch global ke sel).
 *
 * Dipisahkan dari `ChartSessionController` untuk meningkatkan *locality* dan mempermudah
 * pengujian terisolasi melalui stub sel Vela.
 */

import {
  MONO_FONT_OPTIONS,
  UI_FONT_OPTIONS,
  resolveEffectiveThemeColors,
  resolveThemeConfig,
} from '../constants/themes';
import type {
  CustomChartBackgroundConfig,
  CustomThemePalette,
  GridMode,
  ThemePresetId,
} from '../types/market';
import {
  deriveBorderColor,
  generateVelaThemeTokens,
  resolveReadableOhlcColor,
  withAlpha,
} from '../utils/colorUtils';

const DEFAULT_CANVAS_FONT_FAMILY =
  "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";
const DEFAULT_CANVAS_MONO_FONT_FAMILY =
  "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";

function isUsableCanvasFontStack(value: string | undefined | null): value is string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed.length > 0 && !trimmed.includes('var(');
}

function resolveCanvasFontWithFallback(
  preferredFont: string | undefined,
  options: Array<{ id: string; css: string }>,
  cssVarNames: string[],
  fallback: string
): string {
  if (isUsableCanvasFontStack(preferredFont)) {
    const matched = options.find((opt) => opt.id === preferredFont.trim());
    if (matched && isUsableCanvasFontStack(matched.css)) {
      return matched.css;
    }
    return preferredFont.trim();
  }
  if (typeof document !== 'undefined' && typeof getComputedStyle === 'function') {
    const rootStyle = getComputedStyle(document.documentElement);
    for (const varName of cssVarNames) {
      const raw = rootStyle.getPropertyValue(varName).trim();
      if (isUsableCanvasFontStack(raw)) {
        return raw;
      }
    }
  }
  return fallback;
}

/**
 * Menyelesaikan font-family nyata untuk Canvas 2D (`ctx.font`).
 * Canvas 2D tidak mendukung sintaksis CSS `var(...)` dan akan menolak seluruh deklarasi font
 * (termasuk `fontSize`, `bold`, dan `italic`) lalu jatuh ke `10px sans-serif`.
 */
export function resolveCanvasFontFamily(preferredUiFont?: string): string {
  return resolveCanvasFontWithFallback(
    preferredUiFont,
    UI_FONT_OPTIONS,
    ['--font-ui', '--font-sans'],
    DEFAULT_CANVAS_FONT_FAMILY
  );
}

/**
 * Menyelesaikan font-family monospace nyata untuk teks metrik/kode di Canvas 2D (`InfoLine`).
 * Membaca `preferredMonoFont` terlebih dulu agar bebas race condition saat mengganti font di UI,
 * lalu fallback ke CSS variable `--font-mono` / `--font-code` (menolak nilai yang mengandung `var(`).
 */
export function resolveCanvasMonoFontFamily(preferredMonoFont?: string): string {
  return resolveCanvasFontWithFallback(
    preferredMonoFont,
    MONO_FONT_OPTIONS,
    ['--font-mono', '--font-code'],
    DEFAULT_CANVAS_MONO_FONT_FAMILY
  );
}

export interface ActiveThemeCandleColors {
  upColor: string;
  downColor: string;
  borderUpColor: string;
  borderDownColor: string;
  wickUpColor: string;
  wickDownColor: string;
}

export interface VisualChromeSnapshot {
  themePreset: ThemePresetId | string;
  fontSize: number;
  fontFamilyUi?: string;
  fontFamilyMono?: string;
  hollowCandles: boolean;
  gridMode: GridMode;
  timezone: string;
  showCurrentPriceLine: boolean;
  priceScaleCountdown: boolean;
  customCandleColors?: { bullColor?: string; bearColor?: string } | null;
  customPalette?: CustomThemePalette | null;
  customChartBackground?: CustomChartBackgroundConfig;
  resolveGridColor: (effectiveText: string, isDark: boolean) => string;
}

export interface ResolvedVisualThemeState {
  candleColors: ActiveThemeCandleColors;
  solidUpColor: string;
  effectiveBg: string;
  effectiveText: string;
  effectiveGrid: string;
  effectiveBorder: string;
  effectiveCrosshair: string;
  isCustomBg: boolean;
  themeObj: {
    background: string;
    surfaceBackground: string;
    textColor: string;
    gridColor: string;
    borderColor: string;
    crosshair: string;
    crosshairColor: string;
    upColor: string;
    downColor: string;
    fontSize: number;
    fontFamily: string;
    monoFontFamily: string;
  };
  globalRendererPatch: {
    layout: {
      background: string;
      textColor: string;
      borderColor: string;
      fontSize: number;
      fontFamily: string;
    };
    grid: {
      vertLines: { visible: boolean; color: string };
      horzLines: { visible: boolean; color: string };
    };
    crosshair: {
      color: string;
      labelBackground: string;
    };
    panes: {
      separatorColor: string;
    };
    priceScale: {
      borderColor: string;
      currentPriceLine: boolean;
      countdown: boolean;
    };
    timeScale: {
      timezone: string;
    };
  };
}

/** Menghitung seluruh warna, token tema, dan patch renderer global kanvas aktif. */
export function resolveVisualThemeState(snap: VisualChromeSnapshot): ResolvedVisualThemeState {
  const cfg = resolveThemeConfig(snap.themePreset);
  const isCustomPaletteActive = Boolean(snap.customPalette && snap.customPalette.enabled !== false);
  const cp = snap.customPalette;

  const effectiveUp =
    isCustomPaletteActive && cp?.candles?.bullBody
      ? cp.candles.bullBody
      : snap.customCandleColors?.bullColor || cfg.chart.upColor;

  const effectiveDown =
    isCustomPaletteActive && cp?.candles?.bearBody
      ? cp.candles.bearBody
      : snap.customCandleColors?.bearColor || cfg.chart.downColor;

  const effectiveWickUp =
    isCustomPaletteActive && cp?.candles?.bullWick
      ? cp.candles.bullWick
      : snap.customCandleColors?.bullColor || cfg.chart.wickUpColor || cfg.chart.upColor;

  const effectiveWickDown =
    isCustomPaletteActive && cp?.candles?.bearWick
      ? cp.candles.bearWick
      : snap.customCandleColors?.bearColor || cfg.chart.wickDownColor || cfg.chart.downColor;

  const effectiveBorderUp =
    isCustomPaletteActive && cp?.candles?.bullBorder
      ? cp.candles.bullBorder
      : snap.customCandleColors?.bullColor
        ? deriveBorderColor(snap.customCandleColors.bullColor, 0.15)
        : cfg.chart.borderUpColor || cfg.chart.upColor;

  const effectiveBorderDown =
    isCustomPaletteActive && cp?.candles?.bearBorder
      ? cp.candles.bearBorder
      : snap.customCandleColors?.bearColor
        ? deriveBorderColor(snap.customCandleColors.bearColor, 0.15)
        : cfg.chart.borderDownColor || cfg.chart.downColor;

  const solidUpColor = effectiveUp;
  const candleUpColor = snap.hollowCandles ? 'rgba(0, 0, 0, 0)' : effectiveUp;

  const candleColors: ActiveThemeCandleColors = {
    upColor: candleUpColor,
    downColor: effectiveDown,
    borderUpColor: effectiveBorderUp,
    borderDownColor: effectiveBorderDown,
    wickUpColor: effectiveWickUp,
    wickDownColor: effectiveWickDown,
  };

  const {
    background: effectiveBg,
    textColor: effectiveText,
    isDark: dark,
  } = resolveEffectiveThemeColors(snap.themePreset, snap.customPalette ?? undefined);
  const effectiveGrid = snap.resolveGridColor(effectiveText, dark);
  const effectiveBorder = dark ? withAlpha(effectiveText, 0.14) : withAlpha(effectiveText, 0.18);
  const effectiveCrosshair = dark ? withAlpha(effectiveText, 0.45) : withAlpha(effectiveText, 0.55);
  const isCustomBg =
    snap.customChartBackground?.mode === 'solid' ||
    snap.customChartBackground?.mode === 'gradient';

  const clampedFontSize = Math.max(9, Math.min(32, Math.round(snap.fontSize)));
  const resolvedFontFamily = resolveCanvasFontFamily(snap.fontFamilyUi);
  const resolvedMonoFontFamily = resolveCanvasMonoFontFamily(snap.fontFamilyMono);

  const globalRendererPatch = {
    layout: {
      background: isCustomBg ? 'transparent' : effectiveBg,
      textColor: effectiveText,
      borderColor: effectiveBorder,
      fontSize: clampedFontSize,
      fontFamily: resolvedFontFamily,
    },
    grid: {
      vertLines: { visible: snap.gridMode !== 'hidden', color: effectiveGrid },
      horzLines: { visible: snap.gridMode !== 'hidden', color: effectiveGrid },
    },
    crosshair: {
      color: effectiveCrosshair,
      labelBackground: effectiveText,
    },
    panes: {
      separatorColor: effectiveBorder,
    },
    priceScale: {
      borderColor: effectiveBorder,
      currentPriceLine: snap.showCurrentPriceLine !== false,
      countdown: snap.priceScaleCountdown,
    },
    timeScale: {
      timezone: snap.timezone,
    },
  };

  return {
    candleColors,
    solidUpColor,
    effectiveBg,
    effectiveText,
    effectiveGrid,
    effectiveBorder,
    effectiveCrosshair,
    isCustomBg,
    themeObj: {
      background: isCustomBg ? 'transparent' : effectiveBg,
      surfaceBackground: effectiveBg,
      textColor: effectiveText,
      gridColor: effectiveGrid,
      borderColor: effectiveBorder,
      crosshair: effectiveCrosshair,
      crosshairColor: effectiveCrosshair,
      upColor: effectiveUp,
      downColor: effectiveDown,
      fontSize: clampedFontSize,
      fontFamily: resolvedFontFamily,
      monoFontFamily: resolvedMonoFontFamily,
    },
    globalRendererPatch,
  };
}

/** Membangun patch konfigurasi warna candles/bars/grid tanpa menimpa flag visibilitas lokal. */
export function buildThemeCandleConfig(
  visual: ResolvedVisualThemeState,
  hollowCandles: boolean,
  pendingRestoreBorderVisible?: boolean
) {
  const borderRestore =
    !hollowCandles && pendingRestoreBorderVisible !== undefined
      ? { borderVisible: pendingRestoreBorderVisible }
      : {};
  return {
    candles: {
      upColor: visual.candleColors.upColor,
      downColor: visual.candleColors.downColor,
      borderUpColor: visual.candleColors.borderUpColor,
      borderDownColor: visual.candleColors.borderDownColor,
      wickUpColor: visual.candleColors.wickUpColor,
      wickDownColor: visual.candleColors.wickDownColor,
      ...(hollowCandles ? { borderVisible: true } : borderRestore),
    },
    bars: {
      upColor: visual.solidUpColor,
      downColor: visual.candleColors.downColor,
    },
    grid: visual.globalRendererPatch.grid,
  };
}

/**
 * Menjaga agar garis harga berjalan & label sumbu Y pada candle bullish tetap solid
 * saat mode Hollow Candles membuat `candles.upColor` transparan.
 */
export function installHollowCandleChromeGuardOnCell(
  cell: any,
  isHollow: () => boolean,
  getVisual: () => ResolvedVisualThemeState
): void {
  const chart = cell?.chart || cell?.inner;
  const renderer = chart?.renderer?.renderer || chart?.renderer;
  const chrome = renderer?.chrome;
  if (!chrome || typeof chrome.priceElementColor !== 'function') return;
  if ((chrome.priceElementColor as any).__trawanganHollowGuard) return;

  const orig = chrome.priceElementColor;
  const wrapped = function (this: any, scene: any, coords: any, theme: any, ...rest: any[]) {
    const result = orig.call(this, scene, coords, theme, ...rest);
    if (
      isHollow() &&
      (result === 'rgba(0, 0, 0, 0)' || result === 'rgba(0,0,0,0)' || result === 'transparent')
    ) {
      return getVisual().solidUpColor || result;
    }
    return result;
  };
  (wrapped as any).__trawanganHollowGuard = true;
  chrome.priceElementColor = wrapped;
}

/** Menyinkronkan ulang warna statusline pada satu sel dengan aman. */
export function syncCellStatuslineColorsSafe(cell: any): void {
  if (typeof cell?.syncStatuslineColors === 'function') {
    try {
      cell.syncStatuslineColors();
    } catch (_) {}
  }
}

/**
 * Menjaga agar angka OHLC & persentase perubahan di statusline tetap kontras dan terbaca
 * baik pada mode Hollow Candles maupun palet kustom berkontras rendah.
 */
export function installStatuslineContrastGuardOnCell(
  cell: any,
  getVisual: () => ResolvedVisualThemeState
): void {
  const statusline = cell?.statusline || cell?.chart?.statusline;
  if (!statusline || typeof statusline.setDirectionColors !== 'function') return;
  if ((statusline.setDirectionColors as any).__trawanganContrastGuard) {
    syncCellStatuslineColorsSafe(cell);
    return;
  }

  const origSetDirectionColors = statusline.setDirectionColors.bind(statusline);
  const wrapped = function (
    up: string | null,
    down: string | null,
    isUp: ((bar: any) => boolean) | null = null,
    readout: 'ohlc' | 'value' = 'ohlc'
  ) {
    const visual = getVisual();
    const chart = cell?.chart || cell?.inner;
    const renderer = chart?.renderer?.renderer || chart?.renderer;
    const cfg = typeof renderer?.getConfig === 'function' ? renderer.getConfig() : null;
    const bg = visual.effectiveBg || '#0F0F0F';
    const fallbackText = visual.effectiveText || '#F7F7F7';

    const upFallbackBorder =
      cfg?.candles?.borderUpColor ||
      cfg?.candles?.wickUpColor ||
      visual.candleColors.borderUpColor ||
      visual.candleColors.wickUpColor ||
      visual.solidUpColor;
    const downFallbackBorder =
      cfg?.candles?.borderDownColor ||
      cfg?.candles?.wickDownColor ||
      visual.candleColors.borderDownColor ||
      visual.candleColors.wickDownColor;

    const safeUp = resolveReadableOhlcColor(
      bg,
      up ?? visual.candleColors.upColor,
      upFallbackBorder,
      fallbackText
    );
    const safeDown = resolveReadableOhlcColor(
      bg,
      down ?? visual.candleColors.downColor,
      downFallbackBorder,
      fallbackText
    );

    return origSetDirectionColors(safeUp, safeDown, isUp, readout);
  };
  (wrapped as any).__trawanganContrastGuard = true;
  statusline.setDirectionColors = wrapped;
  syncCellStatuslineColorsSafe(cell);
}

/** Menerapkan latar belakang kanvas kustom & 26 token CSS Vela lokal ke container grafik. */
export function applyContainerBackground(
  container: HTMLElement | null,
  params: {
    themePreset: ThemePresetId | string;
    customChartBackground?: CustomChartBackgroundConfig;
    customPalette?: CustomThemePalette | null;
  }
): void {
  if (!container) return;
  const cfg = resolveThemeConfig(params.themePreset);
  const custom = params.customChartBackground;
  const isCustom = custom?.mode === 'solid' || custom?.mode === 'gradient';

  let backgroundValue = cfg.chart.background;
  if (custom?.mode === 'gradient') {
    const top = custom.gradientTop || '#0F0F0F';
    const bottom = custom.gradientBottom || '#181A20';
    backgroundValue = `linear-gradient(180deg, ${top}, ${bottom})`;
  } else if (custom?.mode === 'solid') {
    backgroundValue = custom.solidColor || '#0F0F0F';
  }

  const {
    background: chartBg,
    textColor: chartText,
    isDark: chartIsDark,
  } = resolveEffectiveThemeColors(params.themePreset, params.customPalette ?? undefined);
  const effectiveChartBg = isCustom
    ? custom?.mode === 'solid'
      ? custom.solidColor || '#0F0F0F'
      : '#0F0F0F'
    : chartBg;

  if (container.style) {
    container.style.background = backgroundValue;
    if (typeof container.style.setProperty === 'function') {
      const velaTokens = generateVelaThemeTokens(
        effectiveChartBg,
        chartText,
        chartIsDark ? withAlpha(chartText, 0.14) : withAlpha(chartText, 0.18)
      );
      for (const [tokenKey, tokenVal] of Object.entries(velaTokens)) {
        container.style.setProperty(tokenKey, String(tokenVal));
      }
    }
  }

  const forceTransparent = (el: Element) => {
    if (typeof (el as any)?.style?.setProperty === 'function') {
      (el as HTMLElement).style.setProperty('background', 'transparent', 'important');
    } else if ((el as HTMLElement)?.style) {
      (el as HTMLElement).style.background = 'transparent';
    }
  };

  try {
    if (typeof container.querySelectorAll === 'function') {
      const internalWrappers = container.querySelectorAll(
        '.vela-container, .vela-container > div, [data-vela-wrapper], .vela-plot'
      );
      internalWrappers.forEach(forceTransparent);
    }
    if (container.children) {
      for (const child of Array.from(container.children)) {
        forceTransparent(child);
      }
    }
  } catch (_) {}
}
