/**
 * Adapter Host Jembatan MCP untuk menyambungkan `McpBridgeController` ke layanan terminal
 * (`ChartSessionController`, `ChartDrawingController`, `AlertService`, dan `SnapshotService`)
 * sehingga komponen rute `+page.svelte` tetap berupa lapisan presentasi tipis (`ADR-0003`).
 */

import { alertService } from './alertService';
import { chartDrawingController } from './chartDrawingController';
import type { ChartSessionController } from './chartSessionController';
import { captureSnapshot } from './chartSnapshotService';
import { indicatorCatalogService } from './indicatorCatalogService';
import { macroEventsService } from './macroEventsService';
import { derivativesTelemetryService } from './market/derivativesTelemetryService';
import {
  buildMcpTradingPlanObject,
  MAX_MCP_ACTIVE_ALERTS,
  mcpBridge,
  mergeMcpTradingPlanRevision,
  normalizeMcpDrawingSpec,
  type McpBridgeHostPort,
} from './mcpBridgeService';
import { validateAndDryRunPineScript } from './pineValidationService';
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
  showMutationToast: (message: string) => void;
  clearAiDrawingsFromCanvas: () => number;
  afterDomTick: () => Promise<void>;
}

/** Menghapus seluruh coretan buatan MCP (`metadata.source === 'mcp'`) di kanvas aktif. */
export function clearMcpDrawingsOnCanvas(): number {
  const active = chartDrawingController.getSnapshot().activeDrawings || [];
  const aiIds = active
    .filter((d: any) => d?.metadata?.source === 'mcp' && typeof d?.id === 'string')
    .map((d: any) => d.id as string);
  if (aiIds.length > 0) {
    chartDrawingController.handleDrawingRemoved(aiIds);
    mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
  }
  return aiIds.length;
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
      const base = deps.getQuickSnapshotOptions(scope);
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

    focusChartSymbol: async ({ symbol, timeframe, providerId, cellIndex }) => {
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
      deps.showMutationToast(`MCP fokus ke ${after.symbol} (${after.timeframe})`);
      return {
        ok: true,
        symbol: after.symbol,
        providerId: after.providerId,
        timeframe: after.timeframe,
        activeCellIndex: sessionController?.getActiveCellIndex() ?? 0,
      };
    },

    setChartViewport: async ({ action, from, to, preset, barSpacing, cellIndex }) => {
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
      deps.showMutationToast(`MCP atur viewport: ${action}`);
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
    }) => {
      const sessionController = deps.getSessionController();
      if (!sessionController) {
        throw new Error('ChartSessionController belum siap.');
      }
      const cells = sessionController.getAllCells();
      const targetCell = typeof cellIndex === 'number' ? cells[cellIndex] : undefined;

      if (action === 'add') {
        const catalogMatch = indicatorType
          ? indicatorCatalogService.findIndicator(indicatorType, [])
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
        deps.showMutationToast(`MCP pasang indikator ${catalogMatch?.title || indicatorType}`);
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
        deps.showMutationToast(`MCP hapus indikator ${indicatorId}`);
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
        deps.showMutationToast(`MCP ubah tampilan indikator ${existing.title}`);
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
        deps.showMutationToast(`MCP perbarui parameter indikator ${indicatorId}`);
        return {
          ok: true,
          action: 'update_inputs',
          indicatorId,
          indicators: deps.getActiveContext().indicators,
        };
      }

      throw new Error(`Aksi indikator "${action}" tidak dikenal.`);
    },

    addChartDrawings: async ({ drawings, tag, cellIndex }) => {
      const sessionController = deps.getSessionController();
      focusMultiChartCellByIndex(sessionController, cellIndex);
      const bars = sessionController ? sessionController.getActiveBars() : [];
      const fallbackTime =
        bars.length > 0 ? Number(bars[bars.length - 1]?.time || Date.now()) : Date.now();
      const createdItems: any[] = [];
      for (const rawItem of drawings) {
        const spec = normalizeMcpDrawingSpec(rawItem, { tag, fallbackTime });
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
      deps.showMutationToast(`MCP menambahkan ${createdItems.length} coretan`);
      return {
        ok: true,
        count: createdItems.length,
        createdIds: createdItems.map((d) => d.id),
      };
    },

    updateChartDrawing: async ({ id, anchors, price, style, text, visible }) => {
      const existing = chartDrawingController.getDrawingById(id) as any;
      if (!existing) {
        throw new Error(`Objek coretan "${id}" tidak ditemukan di chart aktif.`);
      }
      if (existing?.metadata?.source !== 'mcp') {
        throw new Error(
          `Akses ditolak: coretan "${id}" dibuat secara manual oleh user dan dilindungi.`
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
        patch.text =
          typeof text === 'string'
            ? { ...(existing.text || {}), content: text, value: text }
            : text;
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
      deps.showMutationToast(`MCP memperbarui coretan ${id}`);
      return { ok: true, id };
    },

    removeChartDrawings: async ({ ids, clearAiOnly }) => {
      if (clearAiOnly) {
        const removedCount = deps.clearAiDrawingsFromCanvas();
        deps.showMutationToast(`MCP membersihkan ${removedCount} coretan AI`);
        return { ok: true, clearAiOnly: true, removedCount };
      }
      const requested = Array.isArray(ids) ? ids : [];
      const allowedIds: string[] = [];
      const blockedManualIds: string[] = [];
      for (const id of requested) {
        const target = chartDrawingController.getDrawingById(id) as any;
        if (!target) continue;
        if (target?.metadata?.source === 'mcp') {
          allowedIds.push(id);
        } else {
          blockedManualIds.push(id);
        }
      }
      if (allowedIds.length === 0 && blockedManualIds.length > 0) {
        throw new Error(
          `Penghapusan ditolak: ID (${blockedManualIds.join(', ')}) adalah coretan manual user.`
        );
      }
      if (allowedIds.length > 0) {
        chartDrawingController.handleDrawingRemoved(allowedIds);
        mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
        deps.showMutationToast(`MCP menghapus ${allowedIds.length} coretan AI`);
      }
      return {
        ok: true,
        removedIds: allowedIds,
        blockedManualIds,
      };
    },

    createTradingPlan: async (params) => {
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
        deps.showMutationToast(`MCP membuka draf Trade Plan ${targetSymbol}`);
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

      const mcpPlanId = `mcp_plan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
        `MCP memplot Trade Plan ${plan.bias.toUpperCase()} (${targetSymbol})`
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
      const ctx = deps.getActiveContext();
      const activePlansList = chartDrawingController.getAllActivePlans();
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
      deps.showMutationToast(`MCP merevisi Trade Plan ${target.symbol || ctx.symbol}`);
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

    removeTradingPlan: async ({ planId, aiOnly }) => {
      const activePlansList = chartDrawingController.getAllActivePlans();
      const targetId = planId ? String(paramsClean(planId)).trim() : '';
      const target = targetId
        ? activePlansList.find((p) => p.id === targetId)
        : activePlansList[activePlansList.length - 1];
      if (!target) {
        throw new Error('Active Trading Plan target tidak ditemukan.');
      }
      const isMcpPlan = (target as any).source === 'mcp' || target.id.startsWith('mcp_plan_');
      if (aiOnly !== false && !isMcpPlan) {
        throw new Error(`Penghapusan ditolak: plan "${target.id}" dibuat secara manual oleh user.`);
      }
      chartDrawingController.removePlan(target.id);
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/plan');
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
      deps.showMutationToast(`MCP menghapus Trade Plan ${target.id}`);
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
    }) => {
      const currentAlerts = alertService.getAlerts();
      const activeMcpAlerts = currentAlerts.filter(
        (a) => a.active && !a.triggered && a.label.startsWith('[MCP]')
      );
      if (activeMcpAlerts.length >= MAX_MCP_ACTIVE_ALERTS) {
        throw new Error(
          `Batas anti-spam tercapai: maksimal ${MAX_MCP_ACTIVE_ALERTS} Price Alert aktif buatan MCP.`
        );
      }
      const cleanBody = (label || `${symbol.toUpperCase()} @ ${targetPrice}`)
        .replace(/^\[MCP\]\s*/i, '')
        .trim();
      const mcpLabel = `[MCP] ${cleanBody}`;
      const created = await alertService.addAlert({
        symbol,
        targetPrice,
        condition: (condition as any) || 'crossing',
        frequency: (frequency as any) || 'once',
        label: mcpLabel,
        planId,
        planRole,
      });
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://alerts/list');
      deps.showMutationToast(`MCP membuat Price Alert ${created.symbol} @ ${created.targetPrice}`);
      return {
        ok: true,
        alert: created,
      };
    },

    deletePriceAlert: async ({ id }) => {
      const existing = alertService.getAlerts().find((a) => a.id === id);
      if (!existing) {
        throw new Error(`Price Alert "${id}" tidak ditemukan.`);
      }
      if (!existing.label.startsWith('[MCP]')) {
        throw new Error(
          `Penghapusan ditolak: Price Alert "${id}" dibuat secara manual oleh user dan dilindungi.`
        );
      }
      await alertService.deleteAlert(id);
      mcpBridge.emitDomainEvent('resource_updated', 'trawangan://alerts/list');
      deps.showMutationToast(`MCP menghapus Price Alert ${existing.symbol}`);
      return { ok: true, deletedId: id };
    },
  };
}

function paramsClean(v?: string): string {
  return typeof v === 'string' ? v : '';
}
