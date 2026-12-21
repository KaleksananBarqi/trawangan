/**
 * Module dalam (`SnapshotComposer`) untuk menyatukan perakitan `SnapshotOptions`,
 * resolusi `Chart Canvas Theme` efektif, orkestrasi crop Mobile + komposit canvas,
 * ekspor clipboard/berkas, serta pembuatan caption untuk jalur Quick Snapshot maupun Preview Modal.
 */

import {
  captureSnapshot,
  compositeSnapshot,
  copySnapshotToClipboard,
  createSnapshotThumbnail,
  generateSnapshotFilename,
  resolveMobileSnapshotCropInfo,
  saveSnapshotToFile,
  type CompositeDimensions,
  type MobileCropTransform,
  type SnapshotChartGeometry,
  type SnapshotMetadata,
  type SnapshotMobileAspect,
  type SnapshotMobileCropMode,
  type SnapshotOptions,
  type SnapshotOrientation,
  type SnapshotScaleMultiplier,
  type SnapshotThesisLayout,
} from './chartSnapshotService';
import type { ComputedCropResult } from './mobileSnapshotCrop';
import {
  buildSetupCaption,
  type SetupCaptionOptions,
} from './snapshotCaptionService';
import {
  resolveEffectiveChartThemePreset,
  resolveEffectiveThemePreset,
  resolveThemeConfig,
  type ThemeConfig,
} from '../constants/themes';
import { formatMultiChartLayoutLabel } from '../utils/workspaceLayoutMeta';
import type { ParsedTradingPlan } from './planParserService';
import type { AppSettings } from '../types/market';

export interface SnapshotRequestParams {
  appSettings: AppSettings;
  symbol: string;
  timeframe: string;
  providerId?: string;
  lastPrice: number | null;
  layout: string;
  scope?: 'active' | 'all';
  timestamp?: number;
  scaleMultiplier?: SnapshotScaleMultiplier;
  includeFrame?: boolean;
  includePrice?: boolean;
  includeTimestamp?: boolean;
  includeWatermark?: boolean;
  thesisLayout?: SnapshotThesisLayout;
  activePlans?: Array<ParsedTradingPlan & { hidden?: boolean }>;
  selectedPlan?: (ParsedTradingPlan & { hidden?: boolean }) | null;
  showThesisCards?: boolean;
  systemIsDark?: boolean;
  /** Jika sudah di-resolve oleh pemanggil (mis. reactive `$derived` di `+page.svelte`). */
  effectiveChartPresetOverride?: string;
  orientation?: SnapshotOrientation;
  mobileAspect?: SnapshotMobileAspect;
  mobileCropMode?: SnapshotMobileCropMode;
  mobileShowThesis?: boolean;
  chartGeometry?: SnapshotChartGeometry | null;
  mobileCropTransform?: MobileCropTransform;
}

export interface SnapshotComposeResult {
  canvas: HTMLCanvasElement;
  cropDim: CompositeDimensions | null;
  cropResult: ComputedCropResult | null;
  offScreenFallback: boolean;
}

export type SnapshotExportResult =
  | {
      target: 'clipboard';
      success: true;
      thumbnailUrl?: string;
      scaleMultiplier: SnapshotScaleMultiplier;
    }
  | {
      target: 'file';
      success: boolean;
      filename: string;
      filePath?: string;
      isFallback: boolean;
      thumbnailUrl?: string;
      isClipboardFallback: boolean;
    };

/** Mendeteksi preferensi mode gelap sistem operasi secara aman di browser/Node. */
export function detectSystemIsDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Menentukan konfigurasi `Chart Canvas Theme` efektif secara seragam di seluruh jalur snapshot. */
export function resolveEffectiveSnapshotTheme(
  appSettings: AppSettings,
  systemIsDark: boolean = detectSystemIsDark(),
  effectiveChartPresetOverride?: string
): ThemeConfig {
  if (effectiveChartPresetOverride) {
    return resolveThemeConfig(effectiveChartPresetOverride, appSettings.savedUserThemes);
  }
  const effectiveAppPreset = resolveEffectiveThemePreset(
    appSettings.colorModePreference ?? 'system',
    systemIsDark,
    appSettings.themePreset ?? 'signature',
    appSettings.activeDarkPreset ?? 'signature',
    appSettings.activeLightPreset ?? 'red_folder'
  );
  const effectiveChartPreset = resolveEffectiveChartThemePreset(
    appSettings.syncChartWithAppTheme ?? true,
    effectiveAppPreset,
    appSettings.chartThemePreset ?? 'signature',
    appSettings.colorModePreference ?? 'system',
    systemIsDark,
    appSettings.activeDarkChartPreset,
    appSettings.activeLightChartPreset
  );
  return resolveThemeConfig(effectiveChartPreset, appSettings.savedUserThemes);
}

/** Merakit `SnapshotMetadata` kanonikal untuk cakupan active maupun multi-chart grid. */
export function resolveSnapshotMetadata(params: {
  symbol: string;
  timeframe: string;
  providerId?: string;
  lastPrice: number | null;
  timezone?: string;
  timestamp?: number;
  layout: string;
  scope: 'active' | 'all';
  orientation?: SnapshotOrientation;
}): SnapshotMetadata {
  const isMulti = params.orientation !== 'mobile' && params.scope === 'all';
  const base = {
    providerId: params.providerId || 'binance',
    timezone: params.timezone || 'Asia/Jakarta',
    timestamp: params.timestamp ?? Date.now(),
    layout: params.layout,
  };
  if (isMulti) {
    return {
      ...base,
      symbol: 'MULTI-CHART GRID',
      timeframe: formatMultiChartLayoutLabel(params.layout),
      lastPrice: null,
      scope: 'all',
    };
  }
  return {
    ...base,
    symbol: params.symbol,
    timeframe: params.timeframe,
    lastPrice: params.lastPrice,
    scope: 'active',
  };
}

/**
 * Menyatukan perakitan `SnapshotOptions` untuk jalur Quick Snapshot maupun Preview Modal
 * agar paritas tema kanvas, timezone, plan aktif, dan watermark selalu terjaga.
 */
export function resolveSnapshotRequest(params: SnapshotRequestParams): SnapshotOptions {
  const isMobile = params.orientation === 'mobile';
  const scope = params.scope ?? params.appSettings.snapshotScope ?? 'active';
  const metadata = resolveSnapshotMetadata({
    symbol: params.symbol,
    timeframe: params.timeframe,
    providerId: params.providerId,
    lastPrice: params.lastPrice,
    timezone: params.appSettings.timezone,
    timestamp: params.timestamp,
    layout: params.layout,
    scope,
    orientation: params.orientation,
  });

  const activeTheme = resolveEffectiveSnapshotTheme(
    params.appSettings,
    params.systemIsDark,
    params.effectiveChartPresetOverride
  );
  const backgroundColor =
    activeTheme?.chart?.background || activeTheme?.tokens?.bgDarkest || '#0F0F0F';

  const visiblePlans = (params.activePlans ?? []).filter((p) => !p.hidden);
  const allowDesktopPlans =
    params.showThesisCards !== undefined ? params.showThesisCards : visiblePlans.length > 0;
  const desktopPlans = allowDesktopPlans ? visiblePlans : [];
  const chosenPlan =
    params.selectedPlan !== undefined
      ? params.selectedPlan
      : (desktopPlans[0] ?? null);

  // Di mode Mobile, Trade Plan aktif tetap tersedia untuk blok Thesis meski card kanvas disembunyikan
  const activePlan = isMobile
    ? (params.selectedPlan ?? visiblePlans[0] ?? null)
    : (allowDesktopPlans ? chosenPlan : null);

  const includeFrame = params.includeFrame ?? params.appSettings.snapshotIncludeFrame ?? true;
  const scaleMultiplier = params.scaleMultiplier ?? params.appSettings.snapshotScaleMultiplier ?? 2;
  const thesisLayout = params.thesisLayout ?? params.appSettings.snapshotThesisLayout ?? 'side-panel';
  const hasDesktopPlans = desktopPlans.length > 0;

  const baseWatermark = params.appSettings.securityWatermark ?? {
    text: '',
    opacity: 0.1,
    showOnLiveCanvas: false,
    enabled: false,
  };
  const watermark =
    params.includeWatermark !== undefined
      ? { ...baseWatermark, enabled: params.includeWatermark }
      : baseWatermark;

  return {
    mode: includeFrame ? 'branded' : 'clean',
    scaleMultiplier,
    backgroundColor,
    customBackground: params.appSettings.customChartBackground,
    includePrice: params.includePrice ?? params.appSettings.snapshotIncludePrice ?? true,
    includeTimestamp: params.includeTimestamp ?? params.appSettings.snapshotIncludeTimestamp ?? true,
    metadata,
    userProfile: params.appSettings.userProfile,
    watermark,
    thesisLayout: isMobile ? 'hidden' : (hasDesktopPlans ? thesisLayout : 'hidden'),
    activePlans: isMobile ? (activePlan ? [activePlan] : []) : desktopPlans,
    tradingPlan: activePlan,
    themeConfig: activeTheme,
    ...(isMobile
      ? {
          orientation: 'mobile' as const,
          mobileAspect: params.mobileAspect,
          mobileCropMode: params.mobileCropMode,
          mobileShowThesis: Boolean(activePlan && params.mobileShowThesis),
          chartGeometry: params.chartGeometry ?? null,
          mobileCropTransform: params.mobileCropTransform,
        }
      : {}),
  };
}

/** Mengomposisi kanvas sumber secara sinkron sekaligus menghitung info crop Mobile. */
export function composeSnapshotWithCropInfo(
  sourceCanvas: HTMLCanvasElement,
  options: SnapshotOptions
): SnapshotComposeResult {
  if (options.orientation === 'mobile') {
    const cropInfo = resolveMobileSnapshotCropInfo(
      sourceCanvas.width,
      sourceCanvas.height,
      options
    );
    return {
      canvas: compositeSnapshot(sourceCanvas, options),
      cropDim: cropInfo.dim,
      cropResult: cropInfo.cropResult,
      offScreenFallback: cropInfo.cropResult.offScreenFallback,
    };
  }
  return {
    canvas: compositeSnapshot(sourceCanvas, options),
    cropDim: null,
    cropResult: null,
    offScreenFallback: false,
  };
}

/** Helper asinkron untuk jalur Quick Snapshot (termasuk pemuatan logo/avatar jika ada). */
export async function composeSnapshotAsync(
  sourceCanvas: HTMLCanvasElement,
  options: SnapshotOptions
): Promise<HTMLCanvasElement> {
  return captureSnapshot(sourceCanvas, options);
}

/** Mengekspor kanvas komposit ke clipboard atau file PNG (dengan fallback otomatis ke file bila clipboard diblokir). */
export async function exportSnapshot(
  composite: HTMLCanvasElement,
  target: 'clipboard' | 'file',
  options: SnapshotOptions,
  snapshotDirectory?: string
): Promise<SnapshotExportResult> {
  const thumbUrl = createSnapshotThumbnail(composite);
  const scaleMultiplier = options.scaleMultiplier ?? 2;

  if (target === 'clipboard') {
    const copyResult = await copySnapshotToClipboard(composite);
    if (copyResult.success) {
      return {
        target: 'clipboard',
        success: true,
        thumbnailUrl: thumbUrl,
        scaleMultiplier,
      };
    }
    const filename = generateSnapshotFilename(
      options.metadata.symbol,
      options.metadata.timeframe,
      options.metadata.timestamp
    );
    const saveRes = await saveSnapshotToFile(composite, filename, snapshotDirectory);
    return {
      target: 'file',
      success: saveRes.success !== false,
      filename,
      filePath: saveRes.filePath,
      isFallback: Boolean(saveRes.isFallback),
      thumbnailUrl: thumbUrl,
      isClipboardFallback: true,
    };
  }

  const filename = generateSnapshotFilename(
    options.metadata.symbol,
    options.metadata.timeframe,
    options.metadata.timestamp
  );
  const saveRes = await saveSnapshotToFile(composite, filename, snapshotDirectory);
  return {
    target: 'file',
    success: saveRes.success !== false,
    filename,
    filePath: saveRes.filePath,
    isFallback: Boolean(saveRes.isFallback),
    thumbnailUrl: thumbUrl,
    isClipboardFallback: false,
  };
}

/** Membangun teks caption setup trading dari `SnapshotOptions` aktif. */
export function buildSnapshotCaptionText(
  plan: (ParsedTradingPlan & { id?: string; symbol?: string }) | null | undefined,
  meta: Pick<SnapshotMetadata, 'symbol' | 'timeframe'>,
  options?: SetupCaptionOptions
): string {
  return buildSetupCaption(plan, { symbol: meta.symbol, timeframe: meta.timeframe }, options);
}
