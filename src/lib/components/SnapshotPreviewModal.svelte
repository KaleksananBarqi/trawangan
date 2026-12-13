<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import {
    Camera,
    Copy,
    Download,
    X,
    Check,
    SlidersHorizontal,
    Layers,
    Clock,
    DollarSign,
    Sparkles,
    Image as ImageIcon,
    Plus,
    Minus,
    Folder,
    ShieldCheck,
    Columns2,
    EyeOff,
    Monitor,
    Smartphone,
    Crop,
    Maximize2,
    RotateCcw,
    FileText,
    Move
  } from '@lucide/svelte';
  import {
    THEME_PRESETS,
    resolveThemeConfig,
    resolveEffectiveThemePreset,
    resolveEffectiveChartThemePreset
  } from '../constants/themes';
  import type {
    AppSettings,
    SnapshotScaleMultiplier,
    SnapshotThesisLayout,
    SnapshotOrientation,
    SnapshotMobileAspect,
    SnapshotMobileCropMode
  } from '../types/market';
  import { chartDrawingController, isSameSymbol } from '../services/chartDrawingController';
  import type { ParsedTradingPlan } from '../services/planParserService';
  import {
    compositeSnapshot,
    generateSnapshotFilename,
    copySnapshotToClipboard,
    downloadSnapshot,
    saveSnapshotToFile,
    openSnapshotFolder,
    calculateCompositeDimensions,
    preloadAvatarImage,
    loadOfficialLogo,
    resolveSecurityWatermarkText,
    resolveMobileSnapshotCropInfo,
    resolveLiveChartSnapshotGeometry,
    isManualCropAdjusted,
    DEFAULT_MOBILE_CROP_TRANSFORM,
    type SnapshotOptions,
    type SnapshotMetadata,
    type SnapshotChartGeometry,
    type MobileCropTransform,
    type CompositeDimensions,
    type ComputedCropResult
  } from '../services/chartSnapshotService';
  import { tr } from '../i18n';
  import { formatMultiChartLayoutLabel } from '../utils/workspaceLayoutMeta';
  import { buildSetupCaption } from '../services/snapshotCaptionService';

  interface Props {
    isOpen: boolean;
    activeSymbol: string;
    activeTimeframe: string;
    activeProviderId: string;
    currentPrice?: number | null;
    currentLayout?: string;
    appSettings: AppSettings;
    getScreenshotCanvas: (scope: 'active' | 'all', thesisLayout?: SnapshotThesisLayout) => HTMLCanvasElement | null;
    getChartGeometry?: (planId?: string) => SnapshotChartGeometry | null;
    onUpdateSettings?: (newSettings: Partial<AppSettings>) => void | Promise<void>;
    onClose: () => void;
    onLog?: (message: string, type?: 'info' | 'success' | 'warn') => void;
    activePlans?: Array<ParsedTradingPlan & { id?: string; symbol?: string }>;
    showThesisCards?: boolean;
  }

  let {
    isOpen,
    activeSymbol,
    activeTimeframe,
    activeProviderId,
    currentPrice = null,
    currentLayout = '1',
    appSettings,
    getScreenshotCanvas,
    getChartGeometry,
    onUpdateSettings,
    onClose,
    onLog,
    activePlans,
    showThesisCards,
  }: Props = $props();

  // State Kontrol Interaktif
  let includeFrame = $state(true);
  let includePrice = $state(true);
  let includeTimestamp = $state(true);
  let includeWatermark = $state(false);
  let snapshotScope = $state<'active' | 'all'>('active');
  let scaleMultiplier = $state<SnapshotScaleMultiplier>(2);
  let thesisLayout = $state<SnapshotThesisLayout>('side-panel');

  // State Khusus Mobile Share Mode (Portrait)
  let orientation = $state<SnapshotOrientation>('desktop');
  let mobileAspect = $state<SnapshotMobileAspect>('adaptive');
  let mobileCropMode = $state<SnapshotMobileCropMode>('auto-plan');
  let mobileShowThesis = $state(true);
  let selectedPlanId = $state<string | null>(null);
  let cropTransform = $state<MobileCropTransform>({ ...DEFAULT_MOBILE_CROP_TRANSFORM });
  let offScreenFallback = $state(false);
  let isDraggingCrop = $state(false);

  // Perhitungan Rencana Trading & Status Tesis (#132, #135) — kecualikan plan yang sedang di-hide
  let effectivePlans = $derived.by(() => {
    const isVisiblePlan = (p: ParsedTradingPlan & { hidden?: boolean }) => !p.hidden;
    if (activePlans !== undefined) {
      const visible = activePlans.filter(isVisiblePlan);
      if (snapshotScope === 'all' && orientation === 'desktop') return visible;
      return visible.filter((p) => !p.symbol || isSameSymbol(p.symbol, activeSymbol));
    }
    const filterSym = snapshotScope === 'all' && orientation === 'desktop' ? undefined : activeSymbol;
    return (chartDrawingController?.getActivePlans?.(filterSym) || []).filter(isVisiblePlan);
  });

  let effectiveShowThesis = $derived(
    showThesisCards !== undefined
      ? showThesisCards
      : (chartDrawingController?.isThesisCardsVisible?.() ?? true)
  );

  let hasActivePlans = $derived(effectivePlans.length > 0 && effectiveShowThesis);
  let isMobileCropInteractive = $derived(orientation === 'mobile' && mobileCropMode === 'auto-plan');
  let hasManualCropTransform = $derived(isManualCropAdjusted(cropTransform));

  // State Zoom & Snapshot Frozen Data (Mencegah re-render dari WebSocket ticker)
  let zoomLevel = $state(1);
  let capturedAt = $state<number>(Date.now());
  let capturedPrice = $state<number | null>(null);

  // Cache kanvas sumber grafik saat modal dibuka untuk mencegah re-evaluasi WebGL sinkron (non-reaktif untuk efisiensi Svelte 5)
  let cachedSourceCanvas: HTMLCanvasElement | null = null;
  let cachedGeometry: SnapshotChartGeometry | null = null;
  let lastCropDim: CompositeDimensions | null = null;
  let lastCropResult: ComputedCropResult | null = null;
  let previewImgEl = $state<HTMLImageElement | null>(null);

  // State drag & throttle internal (non-reaktif)
  let dragStartClientX = 0;
  let dragStartClientY = 0;
  let dragStartPanX = 0;
  let dragStartPanY = 0;
  let dragRafId: number | null = null;
  let zoomSettleTimer: any = null;

  // State Pratinjau
  let previewUrl = $state<string>('');
  let previewBlobUrl: string | null = null;
  let previewDimensions = $state<{ width: number; height: number }>({ width: 0, height: 0 });
  let isRendering = $state(false);
  let isExporting = $state(false);
  let renderError = $state<string | null>(null);

  // Status visual aksi
  let copied = $state(false);
  let copyTimer: any = null;

  // State Caption Maker (Share Setup ke Grup)
  let captionText = $state('');
  let captionIncludeThesis = $state(true);
  let captionIncludeHashtags = $state(true);
  let captionCopied = $state(false);
  let captionDirty = $state(false);
  let captionCopyTimer: any = null;

  function buildCaptionForCurrentSelection(): string {
    return buildSetupCaption(
      getSelectedPlan(),
      { symbol: activeSymbol, timeframe: activeTimeframe },
      { includeThesis: captionIncludeThesis, includeHashtags: captionIncludeHashtags }
    );
  }

  function refreshCaption(force = false) {
    if (force || !captionDirty) {
      captionText = buildCaptionForCurrentSelection();
      if (force) captionDirty = false;
    }
  }

  async function handleCopyCaption() {
    if (!captionText.trim()) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(captionText);
        captionCopied = true;
        if (captionCopyTimer) clearTimeout(captionCopyTimer);
        captionCopyTimer = setTimeout(() => {
          captionCopied = false;
          captionCopyTimer = null;
        }, 1800);
        onLog?.('Caption setup disalin ke clipboard.', 'success');
      }
    } catch (_) {
      onLog?.('Gagal menyalin caption ke clipboard.', 'warn');
    }
  }

  // Guard untuk mendeteksi transisi tepi (edge-triggered) buka/tutup modal
  let wasOpen = false;

  /**
   * Membersihkan Object URL blob dari memori untuk mencegah memory leak
   */
  function revokePreviewUrl() {
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      previewBlobUrl = null;
    }
  }

  function getSelectedPlan() {
    if (effectivePlans.length === 0) return null;
    return effectivePlans.find((p) => p.id === selectedPlanId) ?? effectivePlans[0] ?? null;
  }

  function captureSourceForCurrentMode() {
    if (orientation === 'mobile') {
      cachedSourceCanvas = getScreenshotCanvas('active', 'hidden');
      const plan = getSelectedPlan();
      cachedGeometry = getChartGeometry?.(plan?.id) ?? resolveLiveChartSnapshotGeometry(plan);
    } else {
      cachedSourceCanvas = getScreenshotCanvas(snapshotScope, thesisLayout);
      cachedGeometry = null;
    }
  }

  function resetMobileCropTransform() {
    cropTransform = { ...DEFAULT_MOBILE_CROP_TRANSFORM };
  }

  // Inisialisasi snapshot saat modal dibuka dengan guard dan untrack
  // Mencegah cyclic reactive dependency dan WebSocket price flood
  $effect(() => {
    if (isOpen && !wasOpen) {
      wasOpen = true;
      untrack(() => {
        capturedAt = Date.now();
        capturedPrice = currentPrice;
        zoomLevel = 1;
        includeFrame = appSettings.snapshotIncludeFrame ?? true;
        includePrice = appSettings.snapshotIncludePrice ?? true;
        includeTimestamp = appSettings.snapshotIncludeTimestamp ?? true;
        includeWatermark = appSettings.securityWatermark?.enabled ?? false;
        snapshotScope = appSettings.snapshotScope ?? 'active';
        scaleMultiplier = appSettings.snapshotScaleMultiplier ?? 2;
        thesisLayout = appSettings.snapshotThesisLayout ?? 'side-panel';
        orientation = appSettings.snapshotOrientation ?? 'desktop';
        mobileAspect = appSettings.snapshotMobileAspect ?? 'adaptive';
        mobileCropMode = appSettings.snapshotMobileCropMode ?? 'auto-plan';
        mobileShowThesis = appSettings.snapshotMobileShowThesis ?? true;
        selectedPlanId = effectivePlans[0]?.id ?? null;
        resetMobileCropTransform();
        offScreenFallback = false;
        captionDirty = false;
        captionCopied = false;
        refreshCaption(true);

        // Tangkap kanvas sumber & geometri chart sekali saja saat modal dibuka
        captureSourceForCurrentMode();
        renderPreview();
      });
    } else if (!isOpen && wasOpen) {
      wasOpen = false;
      untrack(() => {
        if (copyTimer) {
          clearTimeout(copyTimer);
          copyTimer = null;
        }
        if (captionCopyTimer) {
          clearTimeout(captionCopyTimer);
          captionCopyTimer = null;
        }
        if (dragRafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(dragRafId);
          dragRafId = null;
        }
        if (zoomSettleTimer) {
          clearTimeout(zoomSettleTimer);
          zoomSettleTimer = null;
        }
        isDraggingCrop = false;
        copied = false;
        cachedSourceCanvas = null;
        cachedGeometry = null;
        lastCropDim = null;
        lastCropResult = null;
        revokePreviewUrl();
        previewUrl = '';
      });
    }
  });

  onDestroy(() => {
    if (copyTimer) clearTimeout(copyTimer);
    if (captionCopyTimer) clearTimeout(captionCopyTimer);
    if (dragRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(dragRafId);
    }
    if (zoomSettleTimer) clearTimeout(zoomSettleTimer);
    revokePreviewUrl();
  });

  // Handler Kontrol Zoom (+ / - / Reset 100%)
  function handleZoomIn() {
    zoomLevel = Math.min(3, Math.round((zoomLevel + 0.25) * 100) / 100);
  }

  function handleZoomOut() {
    zoomLevel = Math.max(0.25, Math.round((zoomLevel - 0.25) * 100) / 100);
  }

  function handleResetZoom() {
    zoomLevel = 1;
  }

  // Keyboard shortcut listener (Escape untuk tutup)
  function handleKeyDown(e: KeyboardEvent) {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      onClose();
    }
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) {
      onClose();
    }
  }

  /**
   * Menyimpan perubahan preferensi pengguna secara persisten ke appSettings
   */
  function persistChanges() {
    onUpdateSettings?.({
      snapshotIncludeFrame: includeFrame,
      snapshotIncludePrice: includePrice,
      snapshotIncludeTimestamp: includeTimestamp,
      snapshotScope: snapshotScope,
      snapshotScaleMultiplier: scaleMultiplier,
      snapshotThesisLayout: thesisLayout,
      snapshotOrientation: orientation,
      snapshotMobileAspect: mobileAspect,
      snapshotMobileCropMode: mobileCropMode,
      snapshotMobileShowThesis: mobileShowThesis,
      securityWatermark: {
        ...(appSettings.securityWatermark || { text: '', opacity: 0.10, showOnLiveCanvas: false }),
        enabled: includeWatermark,
      },
    });
  }

  function getEffectiveChartThemeConfig() {
    const systemIsDark = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : true;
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

  function buildCurrentSnapshotOptions(overrideScale?: SnapshotScaleMultiplier): SnapshotOptions {
    const isMobile = orientation === 'mobile';
    const isMulti = !isMobile && snapshotScope === 'all';
    const layoutLabel = formatMultiChartLayoutLabel(currentLayout);

    const metadata: SnapshotMetadata = isMulti ? {
      symbol: 'MULTI-CHART GRID',
      timeframe: layoutLabel,
      providerId: activeProviderId,
      lastPrice: null,
      timezone: appSettings.timezone || 'Asia/Jakarta',
      timestamp: capturedAt,
      layout: currentLayout,
      scope: 'all',
    } : {
      symbol: activeSymbol,
      timeframe: activeTimeframe,
      providerId: activeProviderId,
      lastPrice: capturedPrice,
      timezone: appSettings.timezone || 'Asia/Jakarta',
      timestamp: capturedAt,
      layout: currentLayout,
      scope: 'active',
    };

    const activeTheme = getEffectiveChartThemeConfig();
    const backgroundColor = activeTheme?.chart?.background || activeTheme?.tokens?.bgDarkest || '#0F0F0F';
    // Di mode Mobile, Trade Plan aktif selalu tersedia untuk blok Thesis meskipun Floating Card di live chart disembunyikan
    const selectedPlan = getSelectedPlan();
    const activePlan = isMobile
      ? selectedPlan
      : (hasActivePlans ? selectedPlan : null);

    return {
      mode: includeFrame ? 'branded' : 'clean',
      scaleMultiplier: overrideScale ?? scaleMultiplier,
      backgroundColor,
      customBackground: appSettings.customChartBackground,
      includePrice,
      includeTimestamp,
      metadata,
      userProfile: appSettings.userProfile,
      watermark: {
        ...(appSettings.securityWatermark || { text: '', opacity: 0.10, showOnLiveCanvas: false }),
        enabled: includeWatermark,
      },
      thesisLayout: isMobile ? 'hidden' : (hasActivePlans ? thesisLayout : 'hidden'),
      activePlans: isMobile
        ? (activePlan ? [activePlan] : [])
        : (hasActivePlans ? effectivePlans : []),
      tradingPlan: activePlan,
      themeConfig: activeTheme,
      ...(isMobile ? {
        orientation: 'mobile' as const,
        mobileAspect,
        mobileCropMode,
        mobileShowThesis: Boolean(activePlan && mobileShowThesis),
        chartGeometry: cachedGeometry,
        mobileCropTransform: cropTransform,
      } : {}),
    };
  }

  /**
   * Menghasilkan kanvas komposit snapshot berdasarkan konfigurasi aktif
   */
  function generateCurrentComposite(overrideScale?: SnapshotScaleMultiplier): HTMLCanvasElement | null {
    if (!cachedSourceCanvas) {
      captureSourceForCurrentMode();
    }
    const sourceCanvas = cachedSourceCanvas;
    if (!sourceCanvas) return null;

    const options = buildCurrentSnapshotOptions(overrideScale);
    if (options.orientation === 'mobile') {
      const cropInfo = resolveMobileSnapshotCropInfo(sourceCanvas.width, sourceCanvas.height, options);
      lastCropDim = cropInfo.dim;
      lastCropResult = cropInfo.cropResult;
      offScreenFallback = cropInfo.cropResult.offScreenFallback;
    } else {
      lastCropDim = null;
      lastCropResult = null;
      offScreenFallback = false;
    }

    return compositeSnapshot(sourceCanvas, options);
  }

  /**
   * Me-render ulang gambar pratinjau snapshot secara reaktif dan asinkron.
   * Saat `fastPreview` true (drag/zoom crop aktif), menggunakan skala 1x tanpa spinner agar responsif 60 FPS.
   */
  async function renderPreview(fastPreview = false) {
    if (!fastPreview) {
      isRendering = true;
    }
    renderError = null;

    if (!fastPreview) {
      if (appSettings.userProfile?.avatarDataUrl) {
        await preloadAvatarImage(appSettings.userProfile.avatarDataUrl).catch(() => {});
      }
      await loadOfficialLogo().catch(() => {});
      // Beri jeda tick mikro agar loader spinner ter-render responsif di thread UI
      await new Promise((resolve) => setTimeout(resolve, 16));
    }

    try {
      const composite = generateCurrentComposite(fastPreview ? 1 : undefined);
      if (!composite) {
        renderError = 'Kanvas grafik belum siap atau tidak ditemukan.';
        revokePreviewUrl();
        previewUrl = '';
        return;
      }

      if (!fastPreview) {
        previewDimensions = {
          width: composite.width,
          height: composite.height,
        };
      }

      if (typeof composite.toBlob === 'function') {
        composite.toBlob((blob) => {
          if (!blob) {
            renderError = 'Gagal membuat berkas gambar pratinjau.';
            return;
          }
          revokePreviewUrl();
          previewBlobUrl = URL.createObjectURL(blob);
          previewUrl = previewBlobUrl;
        }, 'image/png');
      } else if (typeof composite.toDataURL === 'function') {
        // Fallback untuk lingkungan tanpa Blob ObjectURL (cth. pengujian headless sederhana)
        revokePreviewUrl();
        previewUrl = composite.toDataURL('image/png');
      } else {
        renderError = 'Format kanvas tidak didukung di lingkungan ini.';
      }
    } catch (err: any) {
      renderError = err?.message || 'Gagal me-render pratinjau snapshot.';
    } finally {
      if (!fastPreview) {
        isRendering = false;
      }
    }
  }

  // Ganti Multiplier Resolusi Snapshot (#125)
  async function handleScaleMultiplierChange(mult: SnapshotScaleMultiplier) {
    if (scaleMultiplier === mult || isRendering) return;
    scaleMultiplier = mult;
    persistChanges();
    await renderPreview();
  }

  // Menghitung estimasi dimensi piksel riil berdasarkan ukuran chart aktual (#125, #135)
  function getEstimatedPixelDimensions(mult: SnapshotScaleMultiplier): string {
    const sourceW = cachedSourceCanvas?.width || (typeof window !== 'undefined' ? window.innerWidth : 1920);
    const sourceH = cachedSourceCanvas?.height || (typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.75) : 1080);
    const dim = calculateCompositeDimensions(sourceW, sourceH, buildCurrentSnapshotOptions(mult));
    return `${mult}x · ${dim.width} × ${dim.height} px`;
  }

  // Handler Orientasi (Desktop vs Mobile Portrait)
  async function handleOrientationChange(nextOrientation: SnapshotOrientation) {
    if (orientation === nextOrientation || isRendering) return;
    orientation = nextOrientation;
    if (nextOrientation === 'mobile') {
      selectedPlanId = effectivePlans[0]?.id ?? null;
      resetMobileCropTransform();
    }
    captureSourceForCurrentMode();
    persistChanges();
    await renderPreview();
  }

  async function handleMobileAspectChange(aspect: SnapshotMobileAspect) {
    if (mobileAspect === aspect || isRendering) return;
    mobileAspect = aspect;
    persistChanges();
    await renderPreview();
  }

  async function handleMobileCropModeChange(mode: SnapshotMobileCropMode) {
    if (mobileCropMode === mode || isRendering) return;
    mobileCropMode = mode;
    if (mode === 'auto-plan') {
      resetMobileCropTransform();
    }
    persistChanges();
    await renderPreview();
  }

  function toggleMobileThesis(e: Event) {
    mobileShowThesis = (e.target as HTMLInputElement).checked;
    persistChanges();
    renderPreview();
  }

  async function handleSelectedPlanChange(e: Event) {
    const nextId = (e.target as HTMLSelectElement).value || null;
    selectedPlanId = nextId;
    resetMobileCropTransform();
    refreshCaption(true);
    captureSourceForCurrentMode();
    await renderPreview();
  }

  function handleResetCropToAuto() {
    if (!hasManualCropTransform) return;
    resetMobileCropTransform();
    renderPreview();
  }

  function adjustCropZoom(delta: number) {
    if (!isMobileCropInteractive) return;
    const nextZoom = Math.min(3, Math.max(0.5, Math.round((cropTransform.zoom + delta) * 100) / 100));
    cropTransform = { ...cropTransform, zoom: nextZoom };
    renderPreview(true);
    if (zoomSettleTimer) clearTimeout(zoomSettleTimer);
    zoomSettleTimer = setTimeout(() => {
      renderPreview(false);
    }, 150);
  }

  function isClientPointInsideChartBox(clientX: number, clientY: number): boolean {
    if (!previewImgEl || !lastCropDim || lastCropDim.width <= 0 || lastCropDim.height <= 0) {
      return isMobileCropInteractive;
    }
    const rect = previewImgEl.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;

    const leftRatio = lastCropDim.chartX / lastCropDim.width;
    const rightRatio = (lastCropDim.chartX + lastCropDim.chartWidth) / lastCropDim.width;
    const topRatio = lastCropDim.chartY / lastCropDim.height;
    const bottomRatio = (lastCropDim.chartY + lastCropDim.chartHeight) / lastCropDim.height;

    const relX = (clientX - rect.left) / rect.width;
    const relY = (clientY - rect.top) / rect.height;
    return relX >= leftRatio && relX <= rightRatio && relY >= topRatio && relY <= bottomRatio;
  }

  function handleCropPointerDown(e: PointerEvent) {
    if (!isMobileCropInteractive || e.button !== 0) return;
    if (!isClientPointInsideChartBox(e.clientX, e.clientY)) return;
    isDraggingCrop = true;
    dragStartClientX = e.clientX;
    dragStartClientY = e.clientY;
    dragStartPanX = cropTransform.panX;
    dragStartPanY = cropTransform.panY;
    try {
      (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
    } catch {}
  }

  function handleCropPointerMove(e: PointerEvent) {
    if (!isDraggingCrop || !isMobileCropInteractive) return;
    const dx = e.clientX - dragStartClientX;
    const dy = e.clientY - dragStartClientY;

    const rect = previewImgEl?.getBoundingClientRect();
    const chartRatioW = lastCropDim && lastCropDim.width > 0 ? lastCropDim.chartWidth / lastCropDim.width : 1;
    const displayedChartW = Math.max(80, (rect?.width || 320) * chartRatioW);
    const cropSrcW = lastCropResult?.cropW || cachedSourceCanvas?.width || 1280;
    const scaleX = lastCropResult?.scaleX || 1;
    const panPerDisplayPx = (cropSrcW / displayedChartW) / scaleX;

    // Geser ke kanan memunculkan candle di sisi kiri (berlawanan arah jendela crop)
    const rawPanX = Math.round(dragStartPanX - dx * panPerDisplayPx);
    const rawPanY = Math.round(dragStartPanY - dy * panPerDisplayPx);

    if (cachedSourceCanvas) {
      const clampedInfo = resolveMobileSnapshotCropInfo(cachedSourceCanvas.width, cachedSourceCanvas.height, {
        ...buildCurrentSnapshotOptions(1),
        mobileCropTransform: { panX: rawPanX, panY: rawPanY, zoom: cropTransform.zoom },
      });
      const clampedX = clampedInfo.cropResult.appliedPanX;
      const clampedY = clampedInfo.cropResult.appliedPanY;
      cropTransform = { ...cropTransform, panX: clampedX, panY: clampedY };

      // Cegah dead zone di tepi: sinkronkan jangkar drag bila pan ter-clamp batas plot
      if (clampedX !== rawPanX) {
        dragStartClientX = e.clientX;
        dragStartPanX = clampedX;
      }
      if (clampedY !== rawPanY) {
        dragStartClientY = e.clientY;
        dragStartPanY = clampedY;
      }
    } else {
      cropTransform = { ...cropTransform, panX: rawPanX, panY: rawPanY };
    }

    if (dragRafId === null && typeof requestAnimationFrame === 'function') {
      dragRafId = requestAnimationFrame(() => {
        dragRafId = null;
        renderPreview(true);
      });
    }
  }

  function handleCropPointerUp(e: PointerEvent) {
    if (!isDraggingCrop) return;
    isDraggingCrop = false;
    try {
      (e.currentTarget as HTMLElement)?.releasePointerCapture?.(e.pointerId);
    } catch {}
    if (dragRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(dragRafId);
      dragRafId = null;
    }
    renderPreview(false);
  }

  function handleCropWheel(e: WheelEvent) {
    if (!isMobileCropInteractive) return;
    if (!isClientPointInsideChartBox(e.clientX, e.clientY)) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.12 : -0.12;
    adjustCropZoom(step);
  }

  // Ganti Opsi Tata Letak Tesis (#132, #135)
  async function handleThesisLayoutChange(layout: SnapshotThesisLayout) {
    if (thesisLayout === layout || isRendering) return;
    thesisLayout = layout;
    cachedSourceCanvas = getScreenshotCanvas(snapshotScope, thesisLayout);
    persistChanges();
    await renderPreview();
  }

  // Toggle Opsi Mode Bingkai
  function toggleFrameMode(frame: boolean) {
    if (includeFrame === frame) return;
    includeFrame = frame;
    persistChanges();
    renderPreview();
  }

  // Toggle Sertakan Harga Terakhir
  function togglePrice(e: Event) {
    includePrice = (e.target as HTMLInputElement).checked;
    persistChanges();
    renderPreview();
  }

  // Toggle Sertakan Waktu Analisis
  function toggleTimestamp(e: Event) {
    includeTimestamp = (e.target as HTMLInputElement).checked;
    persistChanges();
    renderPreview();
  }

  // Toggle Sertakan Watermark Keamanan
  function toggleWatermark(e: Event) {
    includeWatermark = (e.target as HTMLInputElement).checked;
    persistChanges();
    renderPreview();
  }

  // Ganti Cakupan Snapshot (Chart Aktif vs Grid Layout)
  function handleScopeChange(scope: 'active' | 'all') {
    if (snapshotScope === scope) return;
    snapshotScope = scope;
    // Ambil tangkapan kanvas baru khusus untuk scope yang berbeda
    cachedSourceCanvas = getScreenshotCanvas(scope, thesisLayout);
    persistChanges();
    renderPreview();
  }

  // Eksekusi Salin Gambar ke Clipboard
  async function handleCopyToClipboard() {
    if (isExporting || isRendering) return;
    isExporting = true;
    try {
      const composite = generateCurrentComposite();
      if (!composite) {
        onLog?.('Kanvas grafik tidak tersedia untuk disalin.', 'warn');
        return;
      }

      const res = await copySnapshotToClipboard(composite);
      if (res.success) {
        copied = true;
        if (copyTimer) clearTimeout(copyTimer);
        copyTimer = setTimeout(() => {
          copied = false;
        }, 2200);
        onLog?.(`Snapshot grafik disalin ke clipboard! (PNG ${scaleMultiplier}x)`, 'success');
      } else {
        // Fallback jika Clipboard API diblokir oleh browser / OS: simpan ke berkas
        const isMulti = snapshotScope === 'all';
        const filename = generateSnapshotFilename(
          isMulti ? 'MULTI-CHART-GRID' : activeSymbol,
          isMulti ? `layout-${currentLayout}` : activeTimeframe,
          capturedAt
        );
        const saveRes = await saveSnapshotToFile(composite, filename, appSettings.snapshotDirectory);
        onLog?.(`Akses clipboard ditolak. Gambar otomatis disimpan di: ${saveRes.filePath || filename}`, 'info');
      }
    } catch (err: any) {
      onLog?.(err?.message || 'Gagal menyalin gambar ke clipboard.', 'warn');
    } finally {
      isExporting = false;
    }
  }

  // Eksekusi Simpan / Unduh Berkas PNG ke Direktori
  async function handleDownloadImage() {
    if (isExporting || isRendering) return;
    isExporting = true;
    try {
      const composite = generateCurrentComposite();
      if (!composite) {
        onLog?.('Kanvas grafik tidak tersedia untuk diunduh.', 'warn');
        return;
      }

      const isMulti = snapshotScope === 'all';
      const filename = generateSnapshotFilename(
        isMulti ? 'MULTI-CHART-GRID' : activeSymbol,
        isMulti ? `layout-${currentLayout}` : activeTimeframe,
        capturedAt
      );
      const res = await saveSnapshotToFile(composite, filename, appSettings.snapshotDirectory);
      if (res.success) {
        onLog?.(`Snapshot berhasil disimpan di: ${res.filePath || filename} (${scaleMultiplier}x)`, 'success');
      } else {
        onLog?.(res.error || 'Gagal menyimpan gambar snapshot.', 'warn');
      }
    } catch (err: any) {
      onLog?.(err?.message || 'Gagal mengunduh gambar snapshot.', 'warn');
    } finally {
      isExporting = false;
    }
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isOpen}
  <div class="modal-backdrop" onclick={handleBackdropClick} role="presentation">
    <div
      class="snapshot-modal-card obsidian-panel"
      onclick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="snapshot-modal-title"
    >
      <!-- Modal Header -->
      <div class="modal-header">
        <div class="header-left">
          <div class="brand-badge-icon">
            <Camera size={15} />
          </div>
          <div class="header-titles">
            <h3 id="snapshot-modal-title">{$tr('Preview Jepretan Snapshot Chart', 'Pratinjau Snapshot Grafik', 'Chart Snapshot Preview')}</h3>
            <span class="header-subtitle mono-nums">
              {#if orientation === 'desktop' && snapshotScope === 'all'}
                MULTI-CHART GRID · LAYOUT {currentLayout.toUpperCase()} · {activeProviderId.toUpperCase()}
              {:else}
                {activeSymbol} · {activeTimeframe} · {activeProviderId.toUpperCase()}
              {/if}
            </span>
          </div>
        </div>
        <button
          type="button"
          class="close-btn"
          title="Tutup (Esc)"
          aria-label="Tutup Dialog"
          onclick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <!-- Modal Body (Preview & Controls) -->
      <div class="modal-body">
        <!-- Area Pratinjau Visual (Kiri / Tengah) -->
        <div class="preview-stage">
          <!-- Interactive Zoom Controls Toolbar (User Story 12) -->
          <div class="preview-zoom-toolbar">
            <button
              type="button"
              class="zoom-btn"
              title="Perkecil Zoom (-)"
              aria-label="Perkecil Zoom (-)"
              disabled={zoomLevel <= 0.25}
              onclick={handleZoomOut}
            >
              <Minus size={13} />
            </button>
            <button
              type="button"
              class="zoom-btn zoom-reset-btn"
              title="Reset Zoom (100%)"
              aria-label="Reset Zoom (100%)"
              onclick={handleResetZoom}
            >
              <span>{Math.round(zoomLevel * 100)}%</span>
            </button>
            <button
              type="button"
              class="zoom-btn"
              title="Perbesar Zoom (+)"
              aria-label="Perbesar Zoom (+)"
              disabled={zoomLevel >= 3}
              onclick={handleZoomIn}
            >
              <Plus size={13} />
            </button>
          </div>

          <!-- Toolbar Kontrol Crop Interaktif (Khusus Mobile Auto-Crop) -->
          {#if isMobileCropInteractive}
            <div class="mobile-crop-toolbar">
              <span class="crop-hint">
                <Move size={12} />
                <span>{$tr('Geser area chart kanggo ngatur crop', 'Geser area chart untuk atur crop', 'Drag chart area to adjust crop')}</span>
              </span>
              <div class="crop-zoom-controls">
                <button
                  type="button"
                  class="zoom-btn"
                  title={$tr('Cilikno Crop (-)', 'Perkecil Crop (-)', 'Zoom Out Crop (-)')}
                  aria-label={$tr('Cilikno Crop', 'Perkecil Crop', 'Zoom Out Crop')}
                  disabled={cropTransform.zoom <= 0.5}
                  onclick={() => adjustCropZoom(-0.2)}
                >
                  <Minus size={12} />
                </button>
                <span class="crop-zoom-readout mono-nums">{cropTransform.zoom.toFixed(1)}x</span>
                <button
                  type="button"
                  class="zoom-btn"
                  title={$tr('Gedhekno Crop (+)', 'Perbesar Crop (+)', 'Zoom In Crop (+)')}
                  aria-label={$tr('Gedhekno Crop', 'Perbesar Crop', 'Zoom In Crop')}
                  disabled={cropTransform.zoom >= 3}
                  onclick={() => adjustCropZoom(0.2)}
                >
                  <Plus size={12} />
                </button>
                <button
                  type="button"
                  class="crop-reset-btn"
                  title={$tr('Balekno nang posisi Auto-Crop Trade Plan', 'Kembalikan ke posisi Auto-Crop Trade Plan', 'Reset to Auto-Crop Trade Plan')}
                  disabled={!hasManualCropTransform}
                  onclick={handleResetCropToAuto}
                >
                  <RotateCcw size={11} />
                  <span>{$tr('Reset Auto', 'Reset Auto', 'Reset Auto')}</span>
                </button>
              </div>
            </div>
          {/if}

          {#if isMobileCropInteractive && offScreenFallback}
            <div class="crop-offscreen-banner" role="status">
              {$tr(
                'Trade Plan nang njaba area chart saiki. Atur crop manual utawa geser chart.',
                'Trade Plan di luar area chart saat ini. Atur crop manual atau geser chart.',
                'Trade Plan is outside the current chart view. Adjust crop manually or pan the chart.'
              )}
            </div>
          {/if}

          {#if isRendering}
            <div class="preview-loading">
              <span class="loading-spinner"></span>
              <span class="loading-text">Memproses komposit resolusi tinggi ({scaleMultiplier}x)...</span>
              <span class="loading-subtext mono-nums">{getEstimatedPixelDimensions(scaleMultiplier)}</span>
            </div>
          {:else if renderError}
            <div class="preview-error">
              <ImageIcon size={32} class="text-muted" />
              <p class="error-text">{renderError}</p>
            </div>
          {:else if previewUrl}
            <div class="preview-viewport">
              <div
                class="preview-image-box {isMobileCropInteractive ? 'crop-interactive' : ''} {isDraggingCrop ? 'is-dragging' : ''}"
                style="transform: scale({zoomLevel}); transform-origin: center center;"
                onpointerdown={handleCropPointerDown}
                onpointermove={handleCropPointerMove}
                onpointerup={handleCropPointerUp}
                onpointercancel={handleCropPointerUp}
                onwheel={handleCropWheel}
              >
                <img
                  bind:this={previewImgEl}
                  src={previewUrl}
                  alt="Pratinjau Snapshot Grafik"
                  class="preview-img {orientation === 'mobile' ? 'is-mobile-portrait' : ''}"
                  draggable="false"
                />
              </div>
            </div>
          {/if}

          <!-- Metadata Status Bar di bawah pratinjau -->
          <div class="preview-infobar">
            <span class="info-tag mono-nums">
              Dimensi: {previewDimensions.width} × {previewDimensions.height} px ({scaleMultiplier}x · {scaleMultiplier === 1 ? 'Standar' : scaleMultiplier === 2 ? 'HiDPI' : scaleMultiplier === 4 ? 'Ultra HD' : 'Super HD'})
            </span>
            <span class="info-tag format-badge">PNG 100% Client-Side</span>
          </div>
        </div>

        <!-- Sidebar Kontrol Opsi (Kanan) -->
        <div class="controls-sidebar">
          <!-- Pilihan Orientasi: Desktop (Landscape) vs Mobile (Portrait) -->
          <div class="sidebar-section">
            <span class="section-title">{$tr('ORIENTASI SHARE', 'ORIENTASI SHARE', 'SHARE ORIENTATION')}</span>
            <div class="mode-toggle-group">
              <button
                type="button"
                class="mode-btn {orientation === 'desktop' ? 'active' : ''}"
                onclick={() => handleOrientationChange('desktop')}
                disabled={isRendering || isExporting}
              >
                <div class="mode-btn-content">
                  <Monitor size={13} />
                  <span class="btn-title">{$tr('Desktop', 'Desktop', 'Desktop')}</span>
                </div>
                <span class="btn-desc">{$tr('Landscape & Side Panel', 'Landscape & Side Panel', 'Landscape & Side Panel')}</span>
              </button>

              <button
                type="button"
                class="mode-btn {orientation === 'mobile' ? 'active' : ''}"
                onclick={() => handleOrientationChange('mobile')}
                disabled={isRendering || isExporting}
              >
                <div class="mode-btn-content">
                  <Smartphone size={13} class="icon-sparkle" />
                  <span class="btn-title">{$tr('Mobile (HP)', 'Mobile (HP)', 'Mobile (Phone)')}</span>
                </div>
                <span class="btn-desc">{$tr('Portrait kanggo grup/sosmed', 'Portrait untuk grup/sosmed', 'Portrait for group & social')}</span>
              </button>
            </div>
          </div>

          {#if orientation === 'mobile'}
            <!-- Rasio Kartu Mobile: Adaptif Full vs Kunci 9:16 -->
            <div class="sidebar-section">
              <span class="section-title">{$tr('RASIO KARTU MOBILE', 'RASIO KARTU MOBILE', 'MOBILE CARD RATIO')}</span>
              <div class="mode-toggle-group">
                <button
                  type="button"
                  class="mode-btn {mobileAspect === 'adaptive' ? 'active' : ''}"
                  onclick={() => handleMobileAspectChange('adaptive')}
                  disabled={isRendering || isExporting}
                >
                  <div class="mode-btn-content">
                    <Maximize2 size={13} class="icon-sparkle" />
                    <span class="btn-title">{$tr('Adaptif (Full)', 'Adaptif (Full)', 'Adaptive (Full)')}</span>
                  </div>
                  <span class="btn-desc">{$tr('Tesis tampil lengkap mudhun', 'Tesis tampil penuh ke bawah', 'Full thesis expands downward')}</span>
                </button>

                <button
                  type="button"
                  class="mode-btn {mobileAspect === 'story-9-16' ? 'active' : ''}"
                  onclick={() => handleMobileAspectChange('story-9-16')}
                  disabled={isRendering || isExporting}
                >
                  <div class="mode-btn-content">
                    <Smartphone size={13} />
                    <span class="btn-title">{$tr('Kunci 9:16', 'Kunci 9:16', 'Lock 9:16')}</span>
                  </div>
                  <span class="btn-desc">{$tr('Story 1080×1920 (Ringkes)', 'Story 1080×1920 (Ringkas)', 'Story 1080×1920 (Compact)')}</span>
                </button>
              </div>
            </div>

            <!-- Mode Potongan Chart: Auto-Crop Trade Plan vs Full Chart -->
            <div class="sidebar-section">
              <span class="section-title">{$tr('POTONGAN CHART', 'POTONGAN CHART', 'CHART CROP')}</span>
              <div class="mode-toggle-group">
                <button
                  type="button"
                  class="mode-btn {mobileCropMode === 'auto-plan' ? 'active' : ''}"
                  onclick={() => handleMobileCropModeChange('auto-plan')}
                  disabled={isRendering || isExporting}
                >
                  <div class="mode-btn-content">
                    <Crop size={13} class="icon-sparkle" />
                    <span class="btn-title">{$tr('Auto-Crop Plan', 'Auto-Crop Plan', 'Auto-Crop Plan')}</span>
                  </div>
                  <span class="btn-desc">{$tr('Fokus Trade Plan & iso digeser', 'Fokus Trade Plan & bisa digeser', 'Focus Trade Plan & draggable')}</span>
                </button>

                <button
                  type="button"
                  class="mode-btn {mobileCropMode === 'full-chart' ? 'active' : ''}"
                  onclick={() => handleMobileCropModeChange('full-chart')}
                  disabled={isRendering || isExporting}
                >
                  <div class="mode-btn-content">
                    <ImageIcon size={13} />
                    <span class="btn-title">{$tr('Full Chart', 'Full Chart', 'Full Chart')}</span>
                  </div>
                  <span class="btn-desc">{$tr('Tampilno kabeh chart aktif', 'Tampilkan seluruh chart aktif', 'Show entire active chart')}</span>
                </button>
              </div>
            </div>

            <!-- Selector Cepat Jika >1 Trade Plan Aktif (Desktop & Mobile) -->
            <!-- dipindah keluar blok mobile di bawah -->

            <!-- Toggle Sederhana Tampilkan Thesis Trade (independen dari status Floating Card) -->
            {#if effectivePlans.length > 0}
              <div class="sidebar-section">
                <span class="section-title">{$tr('THESIS TRADE', 'THESIS TRADE', 'TRADE THESIS')}</span>
                <div class="toggles-list">
                  <label class="toggle-row">
                    <div class="toggle-label-wrap">
                      <FileText size={13} class="toggle-icon text-brand-cyan" />
                      <span class="toggle-label">{$tr('Tampilno Thesis Trade', 'Tampilkan Thesis Trade', 'Show Trade Thesis')}</span>
                    </div>
                    <input
                      type="checkbox"
                      class="custom-switch"
                      checked={mobileShowThesis}
                      onchange={toggleMobileThesis}
                    />
                  </label>
                </div>
              </div>
            {/if}
          {/if}

          <!-- Selector Cepat Jika >1 Trade Plan Visible (Desktop & Mobile) -->
          {#if effectivePlans.length > 1 && (orientation === 'mobile' || hasActivePlans)}
            <div class="sidebar-section">
              <label for="snapshot-plan-selector" class="section-title">
                {$tr(`PILIH TRADE PLAN (${effectivePlans.length})`, `PILIH TRADE PLAN (${effectivePlans.length})`, `SELECT TRADE PLAN (${effectivePlans.length})`)}
              </label>
              <select
                id="snapshot-plan-selector"
                aria-label={$tr('Pilih Trade Plan untuk snapshot', 'Pilih Trade Plan untuk snapshot', 'Select Trade Plan for snapshot')}
                class="plan-selector-input mono-nums"
                value={selectedPlanId ?? effectivePlans[0]?.id ?? ''}
                onchange={handleSelectedPlanChange}
                disabled={isRendering || isExporting}
              >
                {#each effectivePlans as plan, idx (plan.id || idx)}
                  <option value={plan.id}>
                    #{idx + 1} · {(plan.bias || 'bullish').toUpperCase()} · Entry {plan.entry} · {plan.targets?.length || 0} TP
                  </option>
                {/each}
              </select>
            </div>
          {/if}

          <!-- Pilihan Multiplier Skala Resolusi (#125) -->
          <div class="sidebar-section">
            <span class="section-title">RESOLUSI EKSPOR (SCALE MULTIPLIER)</span>
            <div class="scale-multiplier-grid">
              {#each ([1, 2, 4, 6] as const) as mult}
                <button
                  type="button"
                  class="scale-multiplier-card {scaleMultiplier === mult ? 'active' : ''}"
                  onclick={() => handleScaleMultiplierChange(mult)}
                  disabled={isRendering || isExporting}
                >
                  <div class="scale-card-header">
                    <span class="scale-badge-tag">{mult}x</span>
                    <span class="scale-label-name">
                      {mult === 1 ? 'Standar' : mult === 2 ? 'HiDPI Retina' : mult === 4 ? 'Ultra HD 4K' : 'Super HD 6K'}
                    </span>
                  </div>
                  <span class="scale-pixel-dim mono-nums">
                    {getEstimatedPixelDimensions(mult)}
                  </span>
                </button>
              {/each}
            </div>
          </div>

          <div class="sidebar-section">
            <span class="section-title">GAYA EKSPOR (EXPORT MODE)</span>
            <div class="mode-toggle-group">
              <button
                type="button"
                class="mode-btn {includeFrame ? 'active' : ''}"
                onclick={() => toggleFrameMode(true)}
              >
                <div class="mode-btn-content">
                  <Sparkles size={13} class="icon-sparkle" />
                  <span class="btn-title">Branded Snapshot Frame</span>
                </div>
                <span class="btn-desc">Kartu showcase + Attribution Bar</span>
              </button>

              <button
                type="button"
                class="mode-btn {!includeFrame ? 'active' : ''}"
                onclick={() => toggleFrameMode(false)}
              >
                <div class="mode-btn-content">
                  <ImageIcon size={13} />
                  <span class="btn-title">Clean Chart Export</span>
                </div>
                <span class="btn-desc">Piksel murni tanpa kartu bingkai</span>
              </button>
            </div>
          </div>

          <!-- Pilihan Tata Letak Tesis (#132, #135, khusus mode Desktop) -->
          {#if orientation === 'desktop' && hasActivePlans}
            <div class="sidebar-section">
              <span class="section-title">{$tr('POSISI KARTU TESIS', 'TATA LETAK TESIS', 'THESIS CARD LAYOUT')}</span>
              <div class="mode-toggle-group">
                <button
                  type="button"
                  class="mode-btn {thesisLayout === 'side-panel' ? 'active' : ''}"
                  onclick={() => handleThesisLayoutChange('side-panel')}
                  disabled={isRendering || isExporting}
                >
                  <div class="mode-btn-content">
                    <Columns2 size={13} class="icon-sparkle" />
                    <span class="btn-title">{$tr('Panel Ngisor (Panel Bawah)', 'Panel Bawah (Bawah Grafik)', 'Bottom Panel (Below Chart)')}</span>
                  </div>
                  <span class="btn-desc">{$tr('Susunan seimbang nang ngisor grafik', 'Tersusun seimbang di bawah grafik', 'Balanced layout below chart')}</span>
                </button>

                <button
                  type="button"
                  class="mode-btn {thesisLayout === 'overlay' ? 'active' : ''}"
                  onclick={() => handleThesisLayoutChange('overlay')}
                  disabled={isRendering || isExporting}
                >
                  <div class="mode-btn-content">
                    <Layers size={13} />
                    <span class="btn-title">{$tr('Ngambang nang Dhuwur Grafik', 'Overlay di Atas Grafik', 'Overlay on Chart')}</span>
                  </div>
                  <span class="btn-desc">{$tr('Ngambang nang ndhuwur candle grafik', 'Mengambang di atas lilin grafik', 'Floating over candlesticks')}</span>
                </button>

                <button
                  type="button"
                  class="mode-btn {thesisLayout === 'hidden' ? 'active' : ''}"
                  onclick={() => handleThesisLayoutChange('hidden')}
                  disabled={isRendering || isExporting}
                >
                  <div class="mode-btn-content">
                    <EyeOff size={13} />
                    <span class="btn-title">{$tr('Singidno', 'Sembunyikan', 'Hide')}</span>
                  </div>
                  <span class="btn-desc">{$tr('Singidno Tesis (Mung gambar candle tok)', 'Sembunyikan Tesis (Hanya grafik lilin)', 'Hide Thesis (Candles only)')}</span>
                </button>
              </div>
            </div>
          {/if}

          <!-- Pilihan Multi-Chart Scope (tampil jika layout bukan single 1 dan orientasi Desktop) -->
          {#if orientation === 'desktop' && currentLayout !== '1'}
            <div class="sidebar-section">
              <span class="section-title">CAKUPAN GRAFIK (SCOPE)</span>
              <div class="scope-toggle-group">
                <button
                  type="button"
                  class="scope-btn {snapshotScope === 'active' ? 'active' : ''}"
                  onclick={() => handleScopeChange('active')}
                >
                  <Layers size={12} />
                  <span>Chart Aktif Saja</span>
                </button>
                <button
                  type="button"
                  class="scope-btn {snapshotScope === 'all' ? 'active' : ''}"
                  onclick={() => handleScopeChange('all')}
                >
                  <Layers size={12} class="rotate-icon" />
                  <span>Seluruh Grid Workspace</span>
                </button>
              </div>
            </div>
          {/if}

          <!-- Pilihan Elemen Attribution Bar (hanya relevan di mode branded frame) -->
          {#if includeFrame}
            <div class="sidebar-section">
              <span class="section-title">METADATA ATTRIBUTION BAR</span>
              <div class="toggles-list">
                <label class="toggle-row">
                  <div class="toggle-label-wrap">
                    <DollarSign size={13} class="toggle-icon text-brand-cyan" />
                    <span class="toggle-label">Sertakan Harga Terakhir</span>
                  </div>
                  <input
                    type="checkbox"
                    class="custom-switch"
                    checked={includePrice}
                    onchange={togglePrice}
                  />
                </label>

                <label class="toggle-row">
                  <div class="toggle-label-wrap">
                    <Clock size={13} class="toggle-icon text-muted" />
                    <span class="toggle-label">Sertakan Waktu Analisis</span>
                  </div>
                  <input
                    type="checkbox"
                    class="custom-switch"
                    checked={includeTimestamp}
                    onchange={toggleTimestamp}
                  />
                </label>
              </div>
            </div>
          {/if}

          <!-- Pilihan Tanda Air Keamanan Anti-Maling (#127) -->
          <div class="sidebar-section">
            <span class="section-title">KEAMANAN & WATERMARK</span>
            <div class="toggles-list">
              <label class="toggle-row">
                <div class="toggle-label-wrap">
                  <ShieldCheck size={13} class="toggle-icon text-brand-cyan" />
                  <div class="toggle-text-col">
                    <span class="toggle-label">Watermark Profil</span>
                    <span class="toggle-hint" title={resolveSecurityWatermarkText(appSettings.securityWatermark, appSettings.userProfile)}>
                      {resolveSecurityWatermarkText(appSettings.securityWatermark, appSettings.userProfile)}
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  class="custom-switch"
                  checked={includeWatermark}
                  onchange={toggleWatermark}
                />
              </label>
            </div>
          </div>

          <!-- Caption Maker (Siap Copas ke Grup) -->
          <div class="sidebar-section">
            <div class="section-title-row">
              <span class="section-title">CAPTION MAKER (SIAP COPAS)</span>
              <button
                type="button"
                class="btn-folder-link"
                title="Generate ulang caption otomatis dari setup aktif"
                onclick={() => refreshCaption(true)}
              >
                <RotateCcw size={10} />
                <span>Reset</span>
              </button>
            </div>

            <div class="caption-options-row">
              <label class="caption-check">
                <input
                  type="checkbox"
                  checked={captionIncludeThesis}
                  onchange={(e) => {
                    captionIncludeThesis = (e.target as HTMLInputElement).checked;
                    refreshCaption(true);
                  }}
                />
                <span>Sertakan Thesis</span>
              </label>
              <label class="caption-check">
                <input
                  type="checkbox"
                  checked={captionIncludeHashtags}
                  onchange={(e) => {
                    captionIncludeHashtags = (e.target as HTMLInputElement).checked;
                    refreshCaption(true);
                  }}
                />
                <span>Sertakan Hashtag</span>
              </label>
            </div>

            <textarea
              class="caption-textarea mono-nums custom-scroll"
              rows={6}
              aria-label="Caption Setup Trading"
              value={captionText}
              oninput={(e) => {
                captionText = (e.target as HTMLTextAreaElement).value;
                captionDirty = true;
              }}
            ></textarea>

            <button
              type="button"
              class="btn-copy-caption {captionCopied ? 'copied' : ''}"
              onclick={handleCopyCaption}
            >
              {#if captionCopied}
                <Check size={12} />
                <span>Caption Tersalin!</span>
              {:else}
                <Copy size={12} />
                <span>Salin Caption</span>
              {/if}
            </button>
          </div>

          <!-- Lokasi Folder Penyimpanan Aktif -->
          <div class="sidebar-section">
            <div class="section-title-row">
              <span class="section-title">LOKASI PENYIMPANAN</span>
              <button
                type="button"
                class="btn-folder-link"
                title="Buka folder penyimpanan di File Manager"
                onclick={() => openSnapshotFolder(appSettings.snapshotDirectory)}
              >
                <Folder size={11} />
                <span>Buka</span>
              </button>
            </div>
            <div class="storage-info-box">
              <span class="storage-path mono-nums" title={appSettings.snapshotDirectory || 'Folder Downloads bawaan sistem'}>
                {appSettings.snapshotDirectory && appSettings.snapshotDirectory.length > 0
                  ? appSettings.snapshotDirectory
                  : 'Downloads (Bawaan OS)'}
              </span>
            </div>
          </div>

          <!-- Ringkasan Informasi Privasi -->
          <div class="sidebar-footer-note">
            <p>
              🔒 <strong>100% Offline:</strong> Seluruh proses komposit berjalan di perangkat Anda tanpa transmisi cloud. Preferensi tersimpan otomatis.
            </p>
          </div>
        </div>
      </div>

      <!-- Modal Actions Footer -->
      <div class="modal-footer">
        <button
          type="button"
          class="btn btn-secondary"
          onclick={onClose}
        >
          Tutup
        </button>

        <div class="primary-actions">
          <!-- Tombol Salin ke Clipboard -->
          <button
            type="button"
            class="btn btn-copy {copied ? 'btn-copied' : ''}"
            onclick={handleCopyToClipboard}
            disabled={isRendering || isExporting}
            title="Salin gambar PNG ke clipboard"
          >
            {#if isExporting}
              <span class="mini-spinner"></span>
              <span>Memproses...</span>
            {:else if copied}
              <Check size={14} class="btn-icon" />
              <span>Tersalin ke Clipboard!</span>
            {:else}
              <Copy size={14} class="btn-icon" />
              <span>Salin ke Clipboard</span>
            {/if}
          </button>

          <!-- Tombol Simpan Berkas PNG -->
          <button
            type="button"
            class="btn btn-download"
            onclick={handleDownloadImage}
            disabled={isRendering || isExporting}
            title="Unduh berkas PNG ke penyimpanan komputer"
          >
            {#if isExporting}
              <span class="mini-spinner"></span>
              <span>Menyimpan...</span>
            {:else}
              <Download size={14} class="btn-icon" />
              <span>Unduh PNG</span>
            {/if}
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 1000;
    background-color: rgba(6, 9, 14, 0.82);
    backdrop-filter: blur(5px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    animation: fadeIn 0.15s ease-out;
  }

  @keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  .snapshot-modal-card {
    width: 1060px;
    max-width: 95vw;
    max-height: 92vh;
    background-color: var(--bg-surface, #111318);
    border: 1px solid var(--border-medium, rgba(255, 255, 255, 0.1));
    border-radius: var(--radius-md, 8px);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.85), 0 0 1px rgba(255, 255, 255, 0.12);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* Header */
  .modal-header {
    height: 52px;
    padding: 0 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background-color: var(--bg-panel, #171920);
    border-bottom: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
    flex-shrink: 0;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .brand-badge-icon {
    width: 28px;
    height: 28px;
    border-radius: 6px;
    background: rgba(255, 105, 180, 0.14);
    color: #ff69b4;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid rgba(255, 105, 180, 0.25);
  }

  .header-titles {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .header-titles h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary, #ffffff);
    letter-spacing: -0.01em;
  }

  .header-subtitle {
    font-size: 11px;
    color: var(--text-muted, #7c828d);
    font-family: var(--font-mono, monospace);
  }

  .close-btn {
    width: 28px;
    height: 28px;
    border-radius: 4px;
    background: transparent;
    border: none;
    color: var(--text-muted, #7c828d);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .close-btn:hover {
    background-color: rgba(255, 255, 255, 0.08);
    color: #ffffff;
  }

  /* Modal Body */
  .modal-body {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  /* Preview Stage */
  .preview-stage {
    flex: 1;
    background-color: #08090b;
    background-image: radial-gradient(rgba(255, 255, 255, 0.04) 1px, transparent 0);
    background-size: 16px 16px;
    padding: 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 380px;
    position: relative;
    overflow: auto;
  }

  .preview-loading,
  .preview-error {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--text-muted, #7c828d);
    font-size: 13px;
  }

  .loading-spinner {
    width: 24px;
    height: 24px;
    border: 2px solid rgba(255, 255, 255, 0.1);
    border-top-color: #ff69b4;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .error-text {
    margin: 0;
    color: #e06c75;
  }

  /* Zoom Toolbar (#95 User Story 12) */
  .preview-zoom-toolbar {
    position: absolute;
    top: 14px;
    right: 14px;
    z-index: 10;
    display: flex;
    align-items: center;
    background: rgba(20, 20, 20, 0.75);
    border: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.12));
    border-radius: var(--radius-xs, 4px);
    backdrop-filter: blur(8px);
    padding: 2px 4px;
    gap: 2px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  }

  .zoom-btn {
    background: transparent;
    border: none;
    color: var(--text-muted, #7c828d);
    padding: 4px 6px;
    cursor: pointer;
    border-radius: 3px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 600;
    font-family: var(--font-mono, monospace);
    transition: all 0.12s ease;
  }

  .zoom-btn:hover:not(:disabled) {
    color: #fff;
    background: rgba(255, 255, 255, 0.08);
  }

  .zoom-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .zoom-reset-btn {
    min-width: 44px;
  }

  .preview-viewport {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1;
    width: 100%;
    min-height: 0;
    overflow: auto;
    margin-bottom: 12px;
  }

  .preview-image-box {
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform 0.15s ease-out;
  }

  .preview-img {
    max-width: 100%;
    max-height: 480px;
    object-fit: contain;
    border-radius: 6px;
    box-shadow: 0 16px 36px rgba(0, 0, 0, 0.65), 0 0 1px rgba(255, 255, 255, 0.15);
  }

  .preview-infobar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 8px;
  }

  .info-tag {
    font-size: 11px;
    color: #7c828d;
    background: rgba(255, 255, 255, 0.04);
    padding: 3px 8px;
    border-radius: 4px;
    border: 1px solid rgba(255, 255, 255, 0.05);
  }

  .format-badge {
    color: #26a69a;
    font-weight: 500;
  }

  /* Sidebar Controls */
  .controls-sidebar {
    width: 320px;
    background-color: var(--bg-panel, #171920);
    border-left: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 20px;
    overflow-y: auto;
  }

  .sidebar-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .section-title {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--text-muted, #7c828d);
  }

  .section-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .btn-folder-link {
    display: flex;
    align-items: center;
    gap: 4px;
    background: transparent;
    border: none;
    color: #ff69b4;
    font-size: 10.5px;
    cursor: pointer;
    padding: 0;
    transition: opacity 0.15s ease;
  }

  .btn-folder-link:hover {
    opacity: 0.8;
    text-decoration: underline;
  }

  .storage-info-box {
    display: flex;
    align-items: center;
    padding: 8px 10px;
    background: rgba(255, 255, 255, 0.02);
    border: 1px dashed var(--border-hairline, rgba(255, 255, 255, 0.06));
    border-radius: 6px;
    overflow: hidden;
  }

  .storage-path {
    font-size: 10.5px;
    color: var(--text-muted, #7c828d);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .loading-text {
    font-size: 13px;
    font-weight: 500;
    color: var(--text-primary, #ffffff);
  }

  .loading-subtext {
    font-size: 11px;
    color: var(--text-muted, #7c828d);
    letter-spacing: 0.02em;
  }

  .mini-spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(0, 0, 0, 0.2);
    border-top-color: currentColor;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    display: inline-block;
  }

  /* Scale Multiplier Grid (#125) */
  .scale-multiplier-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .scale-multiplier-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 8px 10px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
    cursor: pointer;
    text-align: left;
    transition: all 0.15s ease;
    gap: 4px;
  }

  .scale-multiplier-card:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.06);
    border-color: rgba(255, 255, 255, 0.14);
  }

  .scale-multiplier-card.active {
    background: rgba(255, 105, 180, 0.1);
    border-color: #ff69b4;
    box-shadow: 0 0 10px rgba(255, 105, 180, 0.15);
  }

  .scale-multiplier-card:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .scale-card-header {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
  }

  .scale-badge-tag {
    font-family: var(--font-mono, monospace);
    font-size: 11px;
    font-weight: 700;
    color: #ff69b4;
    background: rgba(255, 105, 180, 0.12);
    padding: 1px 4px;
    border-radius: 3px;
  }

  .scale-multiplier-card.active .scale-badge-tag {
    background: #ff69b4;
    color: #0f0f0f;
  }

  .scale-label-name {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-primary, #ffffff);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .scale-pixel-dim {
    font-size: 9.5px;
    color: var(--text-muted, #7c828d);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    width: 100%;
  }

  .scale-multiplier-card.active .scale-pixel-dim {
    color: #ff80bf;
  }

  /* Mode Toggle */
  .mode-toggle-group {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .mode-btn {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 10px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
    cursor: pointer;
    text-align: left;
    transition: all 0.15s ease;
  }

  .mode-btn:hover {
    background: rgba(255, 255, 255, 0.06);
    border-color: rgba(255, 255, 255, 0.12);
  }

  .mode-btn.active {
    background: rgba(255, 105, 180, 0.08);
    border-color: #ff69b4;
  }

  .mode-btn-content {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: #ffffff;
    margin-bottom: 2px;
  }

  .mode-btn.active .mode-btn-content {
    color: #ff69b4;
  }

  .icon-sparkle {
    color: #ff69b4;
  }

  .btn-desc {
    font-size: 10px;
    color: var(--text-muted, #7c828d);
    line-height: 1.25;
  }

  /* Scope Toggle */
  .scope-toggle-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .scope-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 6px;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
    font-size: 12px;
    color: var(--text-secondary, #b0b4bb);
    cursor: pointer;
    transition: all 0.12s ease;
  }

  .scope-btn:hover {
    background: rgba(255, 255, 255, 0.06);
    color: #ffffff;
  }

  .scope-btn.active {
    background: rgba(0, 188, 212, 0.1);
    border-color: #00bcd4;
    color: #00bcd4;
    font-weight: 600;
  }

  .rotate-icon {
    transform: rotate(90deg);
  }

  /* Toggles List */
  .toggles-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: rgba(255, 255, 255, 0.02);
    border: 1px solid rgba(255, 255, 255, 0.04);
    padding: 10px 12px;
    border-radius: 6px;
  }

  .toggle-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    cursor: pointer;
  }

  .toggle-label-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .toggle-label {
    font-size: 12px;
    color: var(--text-primary, #ffffff);
  }

  .toggle-text-col {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .toggle-hint {
    font-size: 10px;
    color: var(--text-muted, #7c828d);
    max-width: 170px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .text-brand-cyan {
    color: #00bcd4;
  }

  .custom-switch {
    appearance: none;
    width: 32px;
    height: 18px;
    background-color: rgba(255, 255, 255, 0.15);
    border-radius: 10px;
    position: relative;
    cursor: pointer;
    outline: none;
    transition: background-color 0.2s ease;
  }

  .custom-switch::after {
    content: '';
    position: absolute;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background-color: #ffffff;
    top: 2px;
    left: 2px;
    transition: transform 0.2s ease;
  }

  .custom-switch:checked {
    background-color: #ff69b4;
  }

  .custom-switch:checked::after {
    transform: translateX(14px);
  }

  /* Footer Note */
  .sidebar-footer-note {
    margin-top: auto;
    font-size: 11px;
    line-height: 1.45;
    color: var(--text-muted, #7c828d);
    background: rgba(255, 255, 255, 0.02);
    border-left: 2px solid #ff69b4;
    padding: 8px 10px;
    border-radius: 0 4px 4px 0;
  }

  .sidebar-footer-note strong {
    color: var(--text-primary, #ffffff);
  }

  /* Modal Footer */
  .modal-footer {
    height: 56px;
    padding: 0 18px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    background-color: var(--bg-panel, #171920);
    border-top: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.06));
    flex-shrink: 0;
  }

  .primary-actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    padding: 0 14px;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.12s ease;
    border: none;
  }

  .btn-secondary {
    background: rgba(255, 255, 255, 0.06);
    color: var(--text-secondary, #b0b4bb);
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  .btn-secondary:hover {
    background: rgba(255, 255, 255, 0.1);
    color: #ffffff;
  }

  .btn-copy {
    background: #00bcd4;
    color: #06090e;
    font-weight: 600;
  }

  .btn-copy:hover {
    background: #26c6da;
    box-shadow: 0 0 12px rgba(0, 188, 212, 0.35);
  }

  .btn-copy.btn-copied {
    background: #26a69a;
    color: #ffffff;
  }

  .btn-download {
    background: #ff69b4;
    color: #0f0f0f;
    font-weight: 600;
  }

  .btn-download:hover {
    background: #ff80bf;
    box-shadow: 0 0 12px rgba(255, 105, 180, 0.35);
  }

  /* Kontrol Crop Interaktif & Gaya Khusus Mobile Share Mode (Adaptif Tema & R-10) */
  .mobile-crop-toolbar {
    position: absolute;
    top: 14px;
    left: 14px;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--bg-elevated, #1e1e1e);
    border: 1px solid var(--border-hairline, #222222);
    border-radius: 6px;
    padding: 4px 8px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
  }

  .crop-hint {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: var(--text-muted, #a3a3a3);
    user-select: none;
  }

  .crop-zoom-controls {
    display: flex;
    align-items: center;
    gap: 4px;
    border-left: 1px solid var(--border-hairline, #222222);
    padding-left: 8px;
  }

  .crop-zoom-readout {
    font-size: 10.5px;
    color: var(--text-primary, #f7f7f7);
    min-width: 28px;
    text-align: center;
  }

  .crop-reset-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: var(--bg-hover, #262626);
    border: 1px solid var(--brand-primary, #ff69b4);
    color: var(--brand-primary, #ff69b4);
    font-size: 10.5px;
    font-weight: 600;
    padding: 3px 7px;
    border-radius: 4px;
    cursor: pointer;
    margin-left: 4px;
    transition: all 0.12s ease;
  }

  .crop-reset-btn:hover:not(:disabled) {
    background: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #0f0f0f);
  }

  .crop-reset-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .crop-offscreen-banner {
    margin-bottom: 8px;
    padding: 5px 10px;
    border-radius: 5px;
    background: var(--bg-elevated, #1e1e1e);
    border: 1px solid var(--border-hairline, #222222);
    color: var(--text-primary, #f7f7f7);
    font-size: 11px;
    text-align: center;
  }

  .preview-image-box.crop-interactive {
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .preview-image-box.crop-interactive.is-dragging {
    cursor: grabbing;
  }

  .preview-img.is-mobile-portrait {
    max-height: 510px;
    width: auto;
  }

  .plan-selector-input {
    width: 100%;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--bg-container, #141414);
    border: 1px solid var(--border-hairline, #222222);
    color: var(--text-primary, #f7f7f7);
    font-size: 11.5px;
    cursor: pointer;
  }

  .plan-selector-input:focus-visible {
    outline: 2px solid var(--brand-primary, #ff69b4);
    outline-offset: 2px;
  }

  .caption-options-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 6px;
  }

  .caption-check {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: var(--text-secondary, #b0b4bb);
    cursor: pointer;
    user-select: none;
  }

  .caption-check input {
    accent-color: #00bcd4;
    cursor: pointer;
  }

  .caption-textarea {
    width: 100%;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--bg-container, #141414);
    border: 1px solid var(--border-hairline, rgba(255, 255, 255, 0.1));
    color: var(--text-primary, #f7f7f7);
    font-size: 11px;
    line-height: 1.45;
    resize: vertical;
    min-height: 92px;
    box-sizing: border-box;
  }

  .caption-textarea:focus {
    outline: none;
    border-color: #00bcd4;
  }

  .btn-copy-caption {
    margin-top: 6px;
    width: 100%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 7px 10px;
    border-radius: 6px;
    border: 1px solid rgba(0, 188, 212, 0.35);
    background: rgba(0, 188, 212, 0.14);
    color: #00bcd4;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.14s ease;
  }

  .btn-copy-caption:hover {
    background: rgba(0, 188, 212, 0.24);
  }

  .btn-copy-caption.copied {
    background: #26a69a;
    border-color: #26a69a;
    color: #ffffff;
  }
</style>
