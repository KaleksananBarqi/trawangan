/**
 * Adapter Host Jembatan MCP untuk menyambungkan `McpBridgeController` ke layanan terminal
 * (`ChartSessionController`, `ChartDrawingController`, `AlertService`, dan `SnapshotService`)
 * sehingga komponen rute `+page.svelte` tetap berupa lapisan presentasi tipis (`ADR-0003`).
 */

import { alertService } from './alertService';
import { chartDrawingController } from './chartDrawingController';
import type { ChartSessionController } from './chartSessionController';
import { captureSnapshot } from './chartSnapshotService';
import { macroEventsService } from './macroEventsService';
import { derivativesTelemetryService } from './market/derivativesTelemetryService';
import {
  buildMcpTradingPlanObject,
  MAX_MCP_ACTIVE_ALERTS,
  mcpBridge,
  mergeMcpTradingPlanRevision,
  normalizeMcpDrawingSpec,
  resolveSourceTag,
  sourceTagAlertPrefix,
  sourceTagLabel,
  sourceTagPlanPrefix,
  type McpBridgeHostPort,
  type McpSourceTag,
} from './mcpBridgeService';
import { validateAndDryRunPineScript } from './pineValidationService';
import {
  normalizeDrawingTextForType,
  resolveDrawingStylePatchFromText,
} from './drawingTextHelper';
import type {
  AppSettings,
  SnapshotThesisLayout,
  TickerInfo,
  Timeframe,
} from '../types/market';

export interface McpBridgeHostDeps {
  getSessionController: () => ChartSessionController | null;
  getChartView: () =>
    | {
        getChartScreenshotCanvas: (
          scope?: 'active' | 'all',
          thesisLayout?: SnapshotThesisLayout
        ) => HTMLCanvasElement | null;
      }
    | null
    | undefined;
  getWorkspaceMeta: () => { id: string; name: string; layout: string };
  getActiveContext: () => {
    symbol: string;
    providerId: string;
    timeframe: Timeframe;
    priceStyle: string;
    indicators: any[];
    ticker: TickerInfo | null;
    appSettings: AppSettings;
  };
  getQuickSnapshotOptions: (scope: 'active' | 'all') => any;
  handleSymbolChange: (symbol: string, providerId?: string) => Promise<void>;
  handleTimeframeChange: (tf: Timeframe) => void;
  syncActiveIndicators: () => void;
  openRightPlanTab: (opts: { subMode: 'preview' | 'form' | 'text' | 'history'; planId?: string | null; initialText?: string }) => void;
  showMutationToast: (message: string, source?: McpSourceTag) => void;
  clearAiDrawingsFromCanvas: (source?: McpSourceTag | 'all') => number;
  afterDomTick: () => Promise<void>;
}

/**
 * Menghapus coretan AI di kanvas aktif sesuai pemilik:
 * `'mcp'` (default, Local MCP Bridge), `'chat'` (Rembug), atau `'all'` (keduanya).
 * Coretan manual trader tidak pernah tersentuh.
 */
export function clearMcpDrawingsOnCanvas(source: McpSourceTag | 'all' = 'mcp'): number {
  const active = chartDrawingController.getSnapshot().activeDrawings || [];
  const aiIds = active
    .filter((d: any) => {
      const owner = d?.metadata?.source;
      if (typeof d?.id !== 'string') return false;
      if (source === 'all') return owner === 'mcp' || owner === 'chat';
      return owner === source;
    })
    .map((d: any) => d.id as string);
  if (aiIds.length > 0) {
    chartDrawingController.handleDrawingRemoved(aiIds);
    mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
  }
  return aiIds.length;
}

/** Menentukan pemilik Trading Plan aktif berdasarkan penanda `source` atau prefix ID. */
function resolvePlanOwner(plan: { id: string; source?: unknown }): McpSourceTag | 'manual' {
  if (plan.source === 'chat' || plan.id.startsWith(sourceTagPlanPrefix('chat'))) return 'chat';
  if (plan.source === 'mcp' || plan.id.startsWith(sourceTagPlanPrefix('mcp'))) return 'mcp';
  return 'manual';
}

function focusMultiChartCellByIndex(
  sessionController: ChartSessionController | null,
  cellIndex?: number
): void {
  if (typeof cellIndex !== 'number' || !sessionController) return;
  const cells = sessionController.getAllCells();
  if (cellIndex < 0 || cellIndex >= cells.length) {
    throw new Error(`Sel multi-chart indeks ${cellIndex} tidak ditemukan.`);
  }
  const curIdx = sessionController.getActiveCellIndex();
  const steps = (cellIndex - curIdx + cells.length) % cells.length;
  for (let i = 0; i < steps; i++) {
    sessionController.focusCellByOffset(1);
  }
}

/** Membuat implementasi lengkap `McpBridgeHostPort` untuk Local MCP Bridge Fase 1–3. */
export function createMcpBridgeHost(deps: McpBridgeHostDeps): McpBridgeHostPort {
  return {
    readLiveSnapshot: () => {
      const sessionController = deps.getSessionController();
      const ws = deps.getWorkspaceMeta();
      const ctx = deps.getActiveContext();
      const cells = sessionController ? sessionController.getCellsSnapshot() : [];
      const activeCell = sessionController?.getActiveCell();
      const allCells = sessionController ? sessionController.getAllCells() : [];
      const activeCellIndex = Math.max(0, allCells.indexOf(activeCell));
      const visibleRange = sessionController ? sessionController.getVisibleRangeSnapshot() : null;
      const telemetryMap = sessionController
        ? sessionController.strategyTelemetry.getAllTelemetry()
        : {};
      const firstStrategy = Object.values(telemetryMap)[0] || null;
      const drawingSnap = chartDrawingController.getSnapshot();
      const derivSnap = derivativesTelemetryService.getSnapshot();

      return {
        workspaceId: ws.id || 'default_workspace',
        workspaceName: ws.name || 'Workspace',
        layout: ws.layout,
        activeCellIndex,
        symbol: ctx.symbol,
        providerId: ctx.providerId,
        timeframe: ctx.timeframe,
        priceStyle: ctx.priceStyle,
        timezone: ctx.appSettings.timezone || 'Asia/Jakarta',
        visibleRange,
        lastPrice: ctx.ticker?.price ?? null,
        cells,
        indicators: ctx.indicators,
        strategyReport: firstStrategy,
        drawings: drawingSnap.activeDrawings,
        activePlans: drawingSnap.activePlans,
        derivatives: derivSnap,
        macroEvents: macroEventsService.getEvents(),
        updatedAt: Date.now(),
      };
    },

    captureChartSnapshot: async ({ scope, includeThesis, branded, scale }) => {
      const ctx = deps.getActiveContext();
      const thesisLayout = ctx.appSettings.snapshotThesisLayout ?? 'side-panel';
      const sourceCanvas = deps.getChartView()?.getChartScreenshotCanvas(scope, thesisLayout);
      if (!sourceCanvas) {
        throw new Error('Kanvas chart WebGL2 belum siap untuk diambil tangkapan layarnya.');
      }
      const base = await deps.getQuickSnapshotOptions(scope);
      const composite = await captureSnapshot(sourceCanvas, {
        ...base,
        mode: branded ? 'branded' : 'clean',
        scaleMultiplier: scale,
        userProfile: branded ? ctx.appSettings.userProfile : undefined,
        watermark: branded ? ctx.appSettings.securityWatermark : undefined,
        activePlans: includeThesis ? base.activePlans : [],
        tradingPlan: includeThesis ? base.tradingPlan : null,
      });
      const dataUrl =
        typeof composite?.toDataURL === 'function' ? composite.toDataURL('image/png') : '';
      if (!dataUrl) {
        throw new Error('Gagal merender kanvas snapshot menjadi PNG.');
      }
      return {
        imageBase64: dataUrl,
        width: composite?.width,
        height: composite?.height,
        scale,
        symbol: ctx.symbol,
        timeframe: ctx.timeframe,
        providerId: ctx.providerId,
      };
    },

    validatePineScript: async ({ code, symbol, timeframe }) => {
      const sessionController = deps.getSessionController();
      const ctx = deps.getActiveContext();
      const bars = sessionController ? sessionController.getActiveBars() : [];
      return await validateAndDryRunPineScript({
        code,
        candles: bars,
        symbol: symbol || ctx.symbol,
        timeframe: timeframe || ctx.timeframe,
      });
    },

    focusChartSymbol: async ({ symbol, timeframe, providerId, cellIndex, sourceTag }) => {
      const owner = resolveSourceTag(sourceTag);
      const sessionController = deps.getSessionController();
      focusMultiChartCellByIndex(sessionController, cellIndex);
      await deps.handleSymbolChange(symbol, providerId);
      const before = deps.getActiveContext();
      if (timeframe && timeframe !== before.timeframe) {
        deps.handleTimeframeChange(timeframe as Timeframe);
      }
      await deps.afterDomTick();
      const after = deps.getActiveContext();
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
      deps.showMutationToast(`${sourceTagLabel(owner)} fokus ke ${after.symbol} (${after.timeframe})`, owner);
      return {
        ok: true,
        symbol: after.symbol,
        providerId: after.providerId,
        timeframe: after.timeframe,
        activeCellIndex: sessionController?.getActiveCellIndex() ?? 0,
      };
    },

    setChartViewport: async ({ action, from, to, preset, barSpacing, cellIndex, sourceTag }) => {
      const owner = resolveSourceTag(sourceTag);
      const sessionController = deps.getSessionController();
      if (!sessionController) {
        throw new Error('ChartSessionController belum siap.');
      }
      const cells = sessionController.getAllCells();
      const targetCell =
        typeof cellIndex === 'number' ? cells[cellIndex] : sessionController.getActiveCell();
      if (!targetCell) {
        throw new Error('Sel chart target tidak ditemukan.');
      }
      const chart = targetCell?.chart || targetCell?.inner || targetCell;

      if (action === 'range') {
        if (typeof chart?.setVisibleRange !== 'function') {
          throw new Error('API setVisibleRange tidak tersedia pada chart aktif.');
        }
        chart.setVisibleRange({ from, to });
      } else if (action === 'preset') {
        const ok = await sessionController.setVisibleRangePreset(preset as any, targetCell);
        if (!ok) {
          throw new Error(`Preset horizon "${preset}" gagal diterapkan.`);
        }
      } else if (action === 'fit_content') {
        if (typeof targetCell.resetView === 'function') {
          targetCell.resetView();
        } else {
          sessionController.fitChart();
        }
      } else if (action === 'scroll_to_realtime') {
        const renderer = chart?.renderer?.renderer || chart?.renderer;
        if (typeof renderer?.scrollToRealtime === 'function') {
          renderer.scrollToRealtime();
        } else if (typeof chart?.scrollToRealtime === 'function') {
          chart.scrollToRealtime();
        } else {
          sessionController.scrollToRealtime();
        }
      } else if (action === 'zoom') {
        sessionController.setBarSpacing(barSpacing as number, targetCell);
      }

      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
      deps.showMutationToast(`${sourceTagLabel(owner)} atur viewport: ${action}`, owner);
      return {
        ok: true,
        action,
        visibleRange: sessionController.getVisibleRangeSnapshot(targetCell),
        barSpacing: sessionController.getBarSpacing(targetCell),
      };
    },

    manageChartIndicators: async ({
      action,
      indicatorType,
      indicatorId,
      inputs,
      visible,
      cellIndex,
      sourceTag,
    }) => {
      const owner = resolveSourceTag(sourceTag);
      const sessionController = deps.getSessionController();
      if (!sessionController) {
        throw new Error('ChartSessionController belum siap.');
      }
      const cells = sessionController.getAllCells();
      const targetCell = typeof cellIndex === 'number' ? cells[cellIndex] : undefined;

      if (action === 'add') {
        const catalogMatch = indicatorType
          ? (await import('./indicatorCatalogService')).indicatorCatalogService.findIndicator(
              indicatorType,
              []
            )
          : null;
        let added = false;
        if (catalogMatch) {
          added = targetCell
            ? await sessionController.addIndicatorToCell(catalogMatch, targetCell, { inputs })
            : await sessionController.addIndicator(catalogMatch, { inputs });
        } else if (indicatorType) {
          added = targetCell
            ? await sessionController.addNativeIndicatorToCell(targetCell, indicatorType, {
                inputs,
              })
            : await sessionController.addNativeIndicator(indicatorType, { inputs });
        }
        if (!added) {
          throw new Error(`Gagal menambahkan indikator "${indicatorType}".`);
        }
        deps.syncActiveIndicators();
        mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
        deps.showMutationToast(`${sourceTagLabel(owner)} pasang indikator ${catalogMatch?.title || indicatorType}`, owner);
        return {
          ok: true,
          action: 'add',
          indicators: deps.getActiveContext().indicators,
        };
      }

      if (action === 'remove') {
        if (!indicatorId) throw new Error('indicatorId wajib diisi.');
        sessionController.removeIndicator(indicatorId);
        deps.syncActiveIndicators();
        mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
        deps.showMutationToast(`${sourceTagLabel(owner)} hapus indikator ${indicatorId}`, owner);
        return {
          ok: true,
          action: 'remove',
          indicatorId,
          indicators: deps.getActiveContext().indicators,
        };
      }

      if (action === 'toggle') {
        if (!indicatorId) throw new Error('indicatorId wajib diisi.');
        const existing = deps.getActiveContext().indicators.find((i) => i.id === indicatorId);
        if (!existing) {
          throw new Error(`Indikator "${indicatorId}" tidak ditemukan di chart aktif.`);
        }
        if (typeof visible !== 'boolean' || existing.visible !== visible) {
          sessionController.toggleIndicatorVisibility(indicatorId);
          deps.syncActiveIndicators();
        }
        mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
        deps.showMutationToast(`${sourceTagLabel(owner)} ubah tampilan indikator ${existing.title}`, owner);
        return {
          ok: true,
          action: 'toggle',
          indicatorId,
          indicators: deps.getActiveContext().indicators,
        };
      }

      if (action === 'update_inputs') {
        if (!indicatorId) throw new Error('indicatorId wajib diisi.');
        const ok = sessionController.updateIndicatorInputs(indicatorId, inputs || {});
        if (!ok) {
          throw new Error(`Gagal memperbarui parameter indikator "${indicatorId}".`);
        }
        deps.syncActiveIndicators();
        mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
        deps.showMutationToast(`${sourceTagLabel(owner)} perbarui parameter indikator ${indicatorId}`, owner);
        return {
          ok: true,
          action: 'update_inputs',
          indicatorId,
          indicators: deps.getActiveContext().indicators,
        };
      }

      throw new Error(`Aksi indikator "${action}" tidak dikenal.`);
    },

    addChartDrawings: async ({ drawings, tag, cellIndex, sourceTag }) => {
      const owner = resolveSourceTag(sourceTag);
      const sessionController = deps.getSessionController();
      focusMultiChartCellByIndex(sessionController, cellIndex);
      const bars = sessionController ? sessionController.getActiveBars() : [];
      const fallbackTime =
        bars.length > 0 ? Number(bars[bars.length - 1]?.time || Date.now()) : Date.now();
      const createdItems: any[] = [];
      for (const rawItem of drawings) {
        const spec = normalizeMcpDrawingSpec(rawItem, { tag, fallbackTime, source: owner });
        const created = chartDrawingController.createDrawing(spec as any);
        if (created && created.id) {
          createdItems.push(created);
        }
      }
      if (createdItems.length === 0) {
        throw new Error('Gagal membuat objek coretan pada kanvas WebGL2 aktif.');
      }
      chartDrawingController.pushUndoAction({ action: 'create', drawings: createdItems });
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
      deps.showMutationToast(`${sourceTagLabel(owner)} menambahkan ${createdItems.length} coretan`, owner);
      return {
        ok: true,
        count: createdItems.length,
        createdIds: createdItems.map((d) => d.id),
      };
    },

    updateChartDrawing: async ({ id, anchors, price, style, text, visible, sourceTag }) => {
      const owner = resolveSourceTag(sourceTag);
      const existing = chartDrawingController.getDrawingById(id) as any;
      if (!existing) {
        throw new Error(`Objek coretan "${id}" tidak ditemukan di chart aktif.`);
      }
      const existingOwner = existing?.metadata?.source;
      if (existingOwner !== owner) {
        const reason =
          existingOwner === 'mcp' || existingOwner === 'chat'
            ? `milik agen AI lain ([${sourceTagLabel(existingOwner)}])`
            : 'coretan manual user';
        throw new Error(
          `Akses ditolak: coretan "${id}" adalah ${reason} dan dilindungi.`
        );
      }
      const activeCell = deps.getSessionController()?.getActiveCell();
      const activeChart = activeCell?.chart || activeCell?.inner;
      const patch: Record<string, any> = {};
      if (Array.isArray(anchors)) patch.anchors = anchors;
      if (typeof price === 'number') {
        patch.price = price;
        if (!patch.anchors && existing.type === 'hline') {
          const prevTime = Number(existing.anchors?.[0]?.time || Date.now());
          patch.anchors = [{ time: prevTime, price }];
        }
      }
      if (style && typeof style === 'object') {
        patch.style = { ...(existing.style || {}), ...style };
      }
      if (text !== undefined) {
        const normalizedText = normalizeDrawingTextForType(existing.type, text, existing.text);
        patch.text = normalizedText;
        const styleFromText = resolveDrawingStylePatchFromText(
          existing.type,
          normalizedText,
          patch.style || existing.style
        );
        if (styleFromText) {
          patch.style = styleFromText;
        }
      }
      if (typeof visible === 'boolean') {
        patch.visible = visible;
      }

      if (typeof activeChart?.drawings?.update === 'function') {
        activeChart.drawings.update(id, patch);
      } else {
        Object.assign(existing, patch);
      }
      if (typeof visible === 'boolean' && typeof activeChart?.drawings?.show === 'function') {
        activeChart.drawings.show(id, visible);
      }
      chartDrawingController.handleDrawingMutated();
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
      deps.showMutationToast(`${sourceTagLabel(owner)} memperbarui coretan ${id}`, owner);
      return { ok: true, id };
    },

    removeChartDrawings: async ({ ids, clearAiOnly, sourceTag }) => {
      const owner = resolveSourceTag(sourceTag);
      if (clearAiOnly) {
        const removedCount = deps.clearAiDrawingsFromCanvas(owner);
        deps.showMutationToast(`${sourceTagLabel(owner)} membersihkan ${removedCount} coretan AI`, owner);
        return { ok: true, clearAiOnly: true, removedCount };
      }
      const requested = Array.isArray(ids) ? ids : [];
      const allowedIds: string[] = [];
      const blockedManualIds: string[] = [];
      const blockedOtherAiIds: string[] = [];
      for (const id of requested) {
        const target = chartDrawingController.getDrawingById(id) as any;
        if (!target) continue;
        const tOwner = target?.metadata?.source;
        if (tOwner === owner) {
          allowedIds.push(id);
        } else if (tOwner === 'mcp' || tOwner === 'chat') {
          blockedOtherAiIds.push(id);
        } else {
          blockedManualIds.push(id);
        }
      }
      if (allowedIds.length === 0 && (blockedManualIds.length > 0 || blockedOtherAiIds.length > 0)) {
        const details: string[] = [];
        if (blockedManualIds.length > 0) {
          details.push(`coretan manual user (${blockedManualIds.join(', ')})`);
        }
        if (blockedOtherAiIds.length > 0) {
          details.push(`coretan agen AI lain (${blockedOtherAiIds.join(', ')})`);
        }
        throw new Error(`Penghapusan ditolak: ${details.join(' dan ')}.`);
      }
      if (allowedIds.length > 0) {
        chartDrawingController.handleDrawingRemoved(allowedIds);
        mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
        deps.showMutationToast(`${sourceTagLabel(owner)} menghapus ${allowedIds.length} coretan AI`, owner);
      }
      return {
        ok: true,
        removedIds: allowedIds,
        blockedManualIds,
        blockedOtherAiIds,
      };
    },

    createTradingPlan: async (params) => {
      const owner = resolveSourceTag(params.sourceTag);
      const ctx = deps.getActiveContext();
      const plan = buildMcpTradingPlanObject(params, {
        symbol: ctx.symbol,
        providerId: ctx.providerId,
        timeframe: ctx.timeframe,
      });
      const targetSymbol = plan.symbol || ctx.symbol;
      const previewOnly = Boolean(params.previewOnly);
      const saveToVault = Boolean(params.saveToVault);

      if (previewOnly) {
        deps.openRightPlanTab({ subMode: 'text', initialText: plan.rawText || '' });
        deps.showMutationToast(`${sourceTagLabel(owner)} membuka draf Trade Plan ${targetSymbol}`, owner);
        return {
          ok: true,
          previewOnly: true,
          savedToVault: false,
          symbol: targetSymbol,
          direction: plan.bias === 'bearish' ? 'SHORT' : 'LONG',
          entry: plan.entry,
          stopLoss: plan.stopLoss,
          targets: (plan.targets || []).map((t) => ({
            label: t.label,
            price: t.price,
            rMultiple: t.rMultiple,
          })),
        };
      }

      const mcpPlanId = `${sourceTagPlanPrefix(owner)}${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const applied = await chartDrawingController.applyTradingPlan(
        { ...plan, id: mcpPlanId },
        {
          planId: mcpPlanId,
          autoCreateAlerts: false,
          skipVaultSave: !saveToVault,
          replaceExistingOnSymbol: false,
        }
      );
      if (!applied) {
        throw new Error('Gagal memproyeksikan Trading Plan ke kanvas aktif.');
      }
      deps.openRightPlanTab({ subMode: 'preview', planId: applied.planId });
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/plan');
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
      deps.showMutationToast(
        `${sourceTagLabel(owner)} memplot Trade Plan ${plan.bias.toUpperCase()} (${targetSymbol})`,
        owner
      );
      return {
        ok: true,
        previewOnly: false,
        savedToVault: saveToVault,
        planId: applied.planId,
        symbol: targetSymbol,
        direction: plan.bias === 'bearish' ? 'SHORT' : 'LONG',
        entry: plan.entry,
        stopLoss: plan.stopLoss,
        targets: (applied.plan?.targets || plan.targets || []).map((t: any) => ({
          label: t.label,
          price: t.price,
          rMultiple: t.rMultiple,
        })),
      };
    },

    updateTradingPlan: async (params) => {
      const owner = resolveSourceTag(params.sourceTag);
      const ctx = deps.getActiveContext();
      const activePlansList = chartDrawingController.planLifecycle.getAllActivePlans();
      if (activePlansList.length === 0) {
        throw new Error('Tidak ada Active Trading Plan untuk direvisi.');
      }
      const targetId = params.planId ? String(params.planId).trim() : '';
      const target = targetId
        ? activePlansList.find((p) => p.id === targetId)
        : activePlansList[activePlansList.length - 1];
      if (!target) {
        throw new Error(`Trading Plan "${targetId}" tidak ditemukan di kanvas aktif.`);
      }
      const planOwner = resolvePlanOwner(target as any);
      if (planOwner !== owner) {
        const reason =
          planOwner === 'manual'
            ? 'dibuat secara manual oleh user'
            : `milik agen AI lain ([${sourceTagLabel(planOwner)}])`;
        throw new Error(`Akses ditolak: plan "${target.id}" ${reason} dan dilindungi.`);
      }
      const saveToVault = Boolean(params.saveToVault);
      const merged = mergeMcpTradingPlanRevision(target, params);
      const updated = await chartDrawingController.updateTradingPlan(target.id, merged, {
        autoCreateAlerts: false,
        skipVaultSave: !saveToVault,
      });
      if (!updated) {
        throw new Error(`Gagal memperbarui Trading Plan "${target.id}".`);
      }
      deps.openRightPlanTab({ subMode: 'preview', planId: target.id });
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/plan');
      deps.showMutationToast(`${sourceTagLabel(owner)} merevisi Trade Plan ${target.symbol || ctx.symbol}`, owner);
      return {
        ok: true,
        savedToVault: saveToVault,
        planId: updated.planId,
        symbol: target.symbol || ctx.symbol,
        direction: merged.bias === 'bearish' ? 'SHORT' : 'LONG',
        entry: merged.entry,
        stopLoss: merged.stopLoss,
        targets: (updated.plan?.targets || merged.targets || []).map((t: any) => ({
          label: t.label,
          price: t.price,
          rMultiple: t.rMultiple,
        })),
      };
    },

    removeTradingPlan: async ({ planId, aiOnly, sourceTag }) => {
      const owner = resolveSourceTag(sourceTag);
      const activePlansList = chartDrawingController.planLifecycle.getAllActivePlans();
      const targetId = planId ? String(paramsClean(planId)).trim() : '';
      const target = targetId
        ? activePlansList.find((p) => p.id === targetId)
        : activePlansList[activePlansList.length - 1];
      if (!target) {
        throw new Error('Active Trading Plan target tidak ditemukan.');
      }
      const planOwner = resolvePlanOwner(target as any);
      if (planOwner !== owner) {
        const reason =
          planOwner === 'manual'
            ? 'dibuat secara manual oleh user'
            : `milik agen AI lain ([${sourceTagLabel(planOwner)}])`;
        throw new Error(`Penghapusan ditolak: plan "${target.id}" ${reason} dan dilindungi.`);
      }
      chartDrawingController.removePlan(target.id);
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/plan');
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
      deps.showMutationToast(`${sourceTagLabel(owner)} menghapus Trade Plan ${target.id}`, owner);
      return { ok: true, removedPlanId: target.id };
    },

    createPriceAlert: async ({
      symbol,
      targetPrice,
      condition,
      frequency,
      label,
      planId,
      planRole,
      sourceTag,
    }) => {
      const owner = resolveSourceTag(sourceTag);
      const prefix = sourceTagAlertPrefix(owner);
      const currentAlerts = alertService.getAlerts();
      const activeOwnAlerts = currentAlerts.filter(
        (a) => a.active && !a.triggered && a.label.startsWith(prefix)
      );
      if (activeOwnAlerts.length >= MAX_MCP_ACTIVE_ALERTS) {
        throw new Error(
          `Batas anti-spam tercapai: maksimal ${MAX_MCP_ACTIVE_ALERTS} Price Alert aktif buatan ${sourceTagLabel(owner)}.`
        );
      }
      const cleanBody = (label || `${symbol.toUpperCase()} @ ${targetPrice}`)
        .replace(/^\[(MCP|Rembug)\]\s*/i, '')
        .trim();
      const mcpLabel = `${prefix} ${cleanBody}`;
      const activeProviderId = deps.getActiveContext().providerId;
      const created = await alertService.addAlert({
        symbol,
        providerId: activeProviderId || undefined,
        targetPrice,
        condition: (condition as any) || 'crossing',
        frequency: (frequency as any) || 'once',
        label: mcpLabel,
        planId,
        planRole,
      });
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://alerts/list');
      deps.showMutationToast(`${sourceTagLabel(owner)} membuat Price Alert ${created.symbol} @ ${created.targetPrice}`, owner);
      return {
        ok: true,
        alert: created,
      };
    },

    deletePriceAlert: async ({ id, sourceTag }) => {
      const owner = resolveSourceTag(sourceTag);
      const existing = alertService.getAlerts().find((a) => a.id === id);
      if (!existing) {
        throw new Error(`Price Alert "${id}" tidak ditemukan.`);
      }
      if (!existing.label.startsWith(sourceTagAlertPrefix(owner))) {
        throw new Error(
          `Penghapusan ditolak: Price Alert "${id}" bukan milik ${sourceTagLabel(owner)} (manual atau milik agen AI lain) dan dilindungi.`
        );
      }
      await alertService.deleteAlert(id);
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://alerts/list');
      deps.showMutationToast(`${sourceTagLabel(owner)} menghapus Price Alert ${existing.symbol}`, owner);
      return { ok: true, deletedId: id };
    },
  };
}

function paramsClean(v?: string): string {
  return typeof v === 'string' ? v : '';
}
