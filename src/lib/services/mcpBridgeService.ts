/**
 * Layanan `MCP Live State Mirror` & jembatan IPC request-reply antara inti Rust MCP
 * dan layanan live frontend Svelte (MarketFeedService, Vela, Pine Worker, Derivatives, Macro).
 */

import type { Candle } from '../types/market';
import { isTauriEnvironment } from '../utils/tauriEnv';
import { marketFeed } from './market';
import { derivativesTelemetryService } from './market/derivativesTelemetryService';
import { filterMacroEvents, macroEventsService } from './macroEventsService';
import { validateAndDryRunPineScript } from './pineValidationService';
import { parseTradingPlan, type ParsedTradingPlan } from './planParserService';
import {
  buildParsedPlanFromFormDraft,
  createEmptyPlanFormDraft,
  planToFormDraft,
} from './tradePlanFormService';
import { normalizeDrawingTextForType } from './drawingTextHelper';

export const MAX_MCP_SNAPSHOT_BYTES = 2 * 1024 * 1024;
export const MAX_MCP_DRAWING_BATCH = 20;
export const MAX_MCP_ACTIVE_ALERTS = 10;

export interface McpStatusInfo {
  enabled: boolean;
  allowMutations: boolean;
  running: boolean;
  configuredPort: number;
  activePort: number | null;
  token: string;
  endpointUrl: string | null;
  runtimeFilePath: string;
  lastError: string | null;
  activeSubscribers: number;
  maxSubscribers: number;
  proxyBinaryPath: string | null;
}

export interface McpActivityEntry {
  timestampMs: number;
  method: string;
  name: string | null;
  ok: boolean;
  durationMs: number;
  error: string | null;
}

export interface McpSelfCheckResult {
  ok: boolean;
  endpoint: string;
  latencyMs: number;
  supportedVersions?: string[];
  serverName?: string;
  serverVersion?: string;
}

export interface McpSnapshotCaptureResult {
  imageBase64: string;
  width?: number;
  height?: number;
  scale?: number;
  symbol?: string;
  timeframe?: string;
  providerId?: string;
}

export interface McpLiveSnapshotPayload {
  workspaceId: string;
  workspaceName: string;
  layout: string;
  activeCellIndex: number;
  symbol: string;
  providerId: string;
  timeframe: string;
  priceStyle?: string | null;
  timezone?: string | null;
  visibleRange?: unknown;
  lastPrice?: number | null;
  cells: unknown[];
  indicators: unknown[];
  strategyReport?: unknown;
  drawings: unknown[];
  activePlans: unknown[];
  derivatives?: unknown;
  macroEvents: unknown[];
  updatedAt: number;
}

export interface McpFrontendRequestPayload {
  reqId: string;
  action: string;
  params: Record<string, any>;
}

/** Sumber pemanggil mutasi: `'mcp'` (Local MCP Bridge eksternal) atau `'chat'` (Rembug in-app). */
export type McpSourceTag = 'mcp' | 'chat';

/** Label tampilan pemilik anotasi untuk toast & prefix alert. */
export function sourceTagLabel(tag: McpSourceTag): string {
  return tag === 'chat' ? 'Rembug' : 'MCP';
}

/** Prefix label Price Alert sesuai pemilik (`[MCP]` atau `[Rembug]`). */
export function sourceTagAlertPrefix(tag: McpSourceTag): string {
  return `[${sourceTagLabel(tag)}]`;
}

/** Prefix ID Trading Plan sesuai pemilik (`mcp_plan_` atau `chat_plan_`). */
export function sourceTagPlanPrefix(tag: McpSourceTag): string {
  return `${tag}_plan_`;
}

/** Normalisasi `sourceTag` dari payload IPC (default aman ke `'mcp'`). */
export function resolveSourceTag(raw: unknown): McpSourceTag {
  return raw === 'chat' ? 'chat' : 'mcp';
}

export interface McpBridgeHostPort {
  readLiveSnapshot: () => McpLiveSnapshotPayload;
  fetchOhlcv?: (
    symbol: string,
    providerId: string | undefined,
    timeframe: string,
    limit: number
  ) => Promise<Candle[]>;
  getDerivativesTelemetry?: (symbol?: string, providerId?: string) => Promise<unknown>;
  listMacroEvents?: (scope?: string, category?: string, impact?: string) => unknown[];
  searchSymbols?: (query: string, providerId?: string, limit?: number) => Promise<unknown[]>;
  getPineStrategyReport?: (cellIndex?: number, includeTrades?: boolean) => unknown;
  listActiveIndicators?: (cellIndex?: number) => unknown[];
  getActiveTradingPlans?: (cellIndex?: number) => unknown[];
  listChartDrawings?: (params: Record<string, any>) => unknown[];
  captureChartSnapshot?: (params: {
    scope: 'active' | 'all';
    includeThesis: boolean;
    branded: boolean;
    scale: 1 | 2;
  }) => Promise<McpSnapshotCaptureResult>;
  validatePineScript?: (params: {
    code: string;
    symbol?: string;
    timeframe?: string;
  }) => Promise<unknown>;
  focusChartSymbol?: (params: {
    symbol: string;
    timeframe?: string;
    providerId?: string;
    cellIndex?: number;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  setChartViewport?: (params: {
    action: string;
    from?: number;
    to?: number;
    preset?: string;
    barSpacing?: number;
    cellIndex?: number;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  manageChartIndicators?: (params: {
    action: string;
    indicatorType?: string;
    indicatorId?: string;
    inputs?: Record<string, any>;
    visible?: boolean;
    cellIndex?: number;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  addChartDrawings?: (params: {
    drawings: Array<Record<string, any>>;
    tag?: string;
    cellIndex?: number;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  updateChartDrawing?: (params: {
    id: string;
    anchors?: Array<{ time: number; price: number }>;
    price?: number;
    style?: Record<string, any>;
    text?: unknown;
    visible?: boolean;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  removeChartDrawings?: (params: {
    ids?: string[];
    clearAiOnly?: boolean;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  createTradingPlan?: (params: Record<string, any>) => Promise<unknown>;
  updateTradingPlan?: (params: Record<string, any>) => Promise<unknown>;
  removeTradingPlan?: (params: {
    planId?: string;
    aiOnly?: boolean;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  createPriceAlert?: (params: {
    symbol: string;
    targetPrice: number;
    condition?: string;
    frequency?: string;
    label?: string;
    planId?: string;
    planRole?: string;
    sourceTag?: McpSourceTag;
  }) => Promise<unknown>;
  deletePriceAlert?: (params: { id: string; sourceTag?: McpSourceTag }) => Promise<unknown>;
}

type InvokeFn = <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
type ListenFn = (
  event: string,
  handler: (event: { payload: McpFrontendRequestPayload }) => void
) => Promise<() => void>;

export interface McpBridgeControllerOptions {
  throttleMs?: number;
  invokeFn?: InvokeFn;
  listenFn?: ListenFn;
  isTauriFn?: () => boolean;
}

async function defaultInvoke<T = unknown>(
  cmd: string,
  args?: Record<string, unknown>
): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function defaultListen(
  event: string,
  handler: (event: { payload: McpFrontendRequestPayload }) => void
): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event');
  return listen<McpFrontendRequestPayload>(event, handler);
}

/** Mengambil status Local MCP Bridge dari inti Rust. */
export async function getMcpStatus(invokeFn: InvokeFn = defaultInvoke): Promise<McpStatusInfo> {
  return invokeFn<McpStatusInfo>('get_mcp_status');
}

/** Mengaktifkan/menonaktifkan Local MCP Bridge, mengganti port loopback, atau mengubah izin mutasi. */
export async function setMcpConfig(
  enabled: boolean,
  port?: number,
  allowMutations?: boolean,
  invokeFn: InvokeFn = defaultInvoke
): Promise<McpStatusInfo> {
  return invokeFn<McpStatusInfo>('set_mcp_config', { enabled, port, allowMutations });
}

/** Menghasilkan ulang Bearer Token 256-bit baru dan merestart listener jika sedang aktif. */
export async function regenerateMcpToken(
  invokeFn: InvokeFn = defaultInvoke
): Promise<McpStatusInfo> {
  return invokeFn<McpStatusInfo>('regenerate_mcp_token');
}

/** Memancarkan event domain MCP ke subscriber `subscriptions/listen` (di-coalesce di Rust). */
export async function emitMcpDomainEvent(
  eventType: 'resource_updated' | 'resources_list_changed',
  uri?: string,
  invokeFn: InvokeFn = defaultInvoke
): Promise<boolean> {
  return invokeFn<boolean>('emit_mcp_domain_event', { eventType, uri: uri ?? null });
}

/** Mengambil ring buffer 20 panggilan MCP terakhir untuk observabilitas Settings UI. */
export async function getMcpActivityLog(
  invokeFn: InvokeFn = defaultInvoke
): Promise<McpActivityEntry[]> {
  return invokeFn<McpActivityEntry[]>('get_mcp_activity_log');
}

/** Menjalankan self-test `server/discover` terautentikasi ke endpoint loopback aktif. */
export async function testMcpSelfCheck(
  invokeFn: InvokeFn = defaultInvoke
): Promise<McpSelfCheckResult> {
  return invokeFn<McpSelfCheckResult>('test_mcp_self_check');
}

function estimateBase64ByteLength(b64: string): number {
  const clean = b64.trim();
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

const DRAWING_TYPE_ALIAS_MAP: Record<string, string> = {
  horizontal_line: 'hline',
  h_line: 'hline',
  vertical_line: 'vline',
  v_line: 'vline',
  fib_retracement: 'fibretracement',
  fib: 'fibretracement',
  fib_extension: 'fibextension',
  extended_line: 'extendedline',
  parallel_channel: 'parallelchannel',
  rect: 'box',
  rectangle: 'box',
  zone: 'box',
  fvg: 'box',
  ob: 'box',
  long_position: 'position',
  short_position: 'position',
};

/**
 * Menormalisasi spesifikasi coretan dari MCP agent ke format `ChartDrawingController`
 * dan menyematkan penanda kepemilikan `metadata.source = 'mcp'`.
 */
export function normalizeMcpDrawingSpec(
  rawSpec: Record<string, any>,
  options?: { tag?: string; fallbackTime?: number; source?: McpSourceTag }
): Record<string, any> {
  const rawType = String(rawSpec?.type || '').trim();
  const lowerType = rawType.toLowerCase();
  const canonicalType = DRAWING_TYPE_ALIAS_MAP[lowerType] || lowerType || 'trendline';

  const normalized: Record<string, any> = {
    ...rawSpec,
    type: canonicalType,
    metadata: {
      ...(rawSpec?.metadata && typeof rawSpec.metadata === 'object' ? rawSpec.metadata : {}),
      source: options?.source === 'chat' ? 'chat' : 'mcp',
      mcpTag: options?.tag || rawSpec?.metadata?.mcpTag || 'ai',
    },
  };

  if (lowerType === 'long_position' && !normalized.direction && !normalized.bias) {
    normalized.direction = 'long';
    normalized.bias = 'bullish';
  } else if (lowerType === 'short_position' && !normalized.direction && !normalized.bias) {
    normalized.direction = 'short';
    normalized.bias = 'bearish';
  }

  if (normalized.text !== undefined && normalized.text !== null) {
    normalized.text = normalizeDrawingTextForType(canonicalType, normalized.text);
  }

  if (
    canonicalType === 'hline' &&
    normalized.price === undefined &&
    Array.isArray(normalized.anchors) &&
    typeof normalized.anchors[0]?.price === 'number'
  ) {
    normalized.price = normalized.anchors[0].price;
  }

  if (
    canonicalType === 'hline' &&
    !Array.isArray(normalized.anchors) &&
    typeof normalized.price === 'number'
  ) {
    normalized.anchors = [{ time: options?.fallbackTime || Date.now(), price: normalized.price }];
  }

  return normalized;
}

function normalizeMcpPlanBias(direction?: unknown): 'bullish' | 'bearish' {
  const dir = String(direction || '').trim().toUpperCase();
  return dir === 'SHORT' || dir === 'SELL' ? 'bearish' : 'bullish';
}

function applyTargetsAndConfluencesToDraft(
  draft: ReturnType<typeof createEmptyPlanFormDraft>,
  params: Record<string, any>
): void {
  if (typeof params.stopLoss === 'number' && Number.isFinite(params.stopLoss)) {
    draft.stopLoss = String(params.stopLoss);
  }
  if (typeof params.riskPercent === 'number' && Number.isFinite(params.riskPercent)) {
    draft.riskPercent = String(params.riskPercent);
  }
  if (typeof params.thesis === 'string') {
    draft.tradeThesis = params.thesis.trim();
  }
  if (Array.isArray(params.targets) && params.targets.length > 0) {
    draft.targets = params.targets
      .map(Number)
      .filter((p) => Number.isFinite(p) && p > 0)
      .map((price, idx) => ({
        id: `tp${idx + 1}`,
        label: `TP${idx + 1}`,
        price: String(price),
        reason: '',
      }));
  }
  if (Array.isArray(params.confluences)) {
    draft.confluenceItems = params.confluences
      .map((c: unknown, idx: number) => ({
        id: `conf_${idx + 1}`,
        title: String(c || '').trim(),
        detail: '',
        passed: true,
        scoreDelta: 1,
      }))
      .filter((c) => c.title.length > 0);
  }
}

function assertValidMcpPlan(plan: ParsedTradingPlan): void {
  if (plan.validation && !plan.validation.valid && Array.isArray(plan.validation.errors) && plan.validation.errors.length > 0) {
    throw new Error(`Validasi harga Trade Plan gagal: ${plan.validation.errors.join('; ')}`);
  }
}

/**
 * Mengonversi payload MCP (`markdown` atau JSON terstruktur) menjadi `ParsedTradingPlan`
 * dengan penanda kepemilikan `source: 'mcp'`.
 */
export function buildMcpTradingPlanObject(
  params: Record<string, any>,
  defaults: { symbol: string; providerId?: string; timeframe?: string }
): ParsedTradingPlan & { source: McpSourceTag } {
  const targetSymbol = String(params.symbol || defaults.symbol || 'BTCUSDT')
    .trim()
    .toUpperCase();

  if (typeof params.markdown === 'string' && params.markdown.trim().length > 0) {
    const parsed = parseTradingPlan(params.markdown);
    if (!parsed || (!parsed.entry && (!parsed.entries || parsed.entries.length === 0))) {
      throw new Error(
        'Teks Markdown Trade Plan tidak dapat diurai menjadi level Entry/SL/TP yang valid.'
      );
    }
    assertValidMcpPlan(parsed);
    return {
      ...parsed,
      symbol: parsed.symbol || targetSymbol,
      source: resolveSourceTag(params.sourceTag),
    } as ParsedTradingPlan & { source: McpSourceTag };
  }

  const draft = createEmptyPlanFormDraft(targetSymbol);
  draft.bias = normalizeMcpPlanBias(params.direction);

  const zone = Array.isArray(params.entryZone)
    ? params.entryZone.map(Number).filter((n) => Number.isFinite(n) && n > 0)
    : [];
  const e1Val =
    typeof params.entry === 'number' && Number.isFinite(params.entry) && params.entry > 0
      ? params.entry
      : zone[0];
  const e2Val =
    typeof params.entry2 === 'number' && Number.isFinite(params.entry2) && params.entry2 > 0
      ? params.entry2
      : zone[1];

  if (e1Val && e2Val && e1Val !== e2Val) {
    draft.entryMode = 'dual';
    draft.e1Price = String(e1Val);
    draft.e2Price = String(e2Val);
    draft.entry = String(e1Val);
  } else if (e1Val) {
    draft.entryMode = 'single';
    draft.entry = String(e1Val);
  }

  applyTargetsAndConfluencesToDraft(draft, params);

  if (Array.isArray(params.contextZones)) {
    draft.contextZones = params.contextZones
      .filter((z) => z && typeof z === 'object')
      .map((z: any, idx: number) => ({
        id: `zone_${idx + 1}`,
        label: String(z.label || z.kind || 'POI Zone'),
        polarity: z.polarity === 'bull' || z.polarity === 'bear' ? z.polarity : undefined,
        low: String(z.low ?? ''),
        high: String(z.high ?? ''),
        kind: z.kind ? String(z.kind) : undefined,
        timeframe: z.timeframe ? String(z.timeframe) : defaults.timeframe,
      }));
  }

  const built = buildParsedPlanFromFormDraft(draft);
  assertValidMcpPlan(built);
  return {
    ...built,
    symbol: targetSymbol,
    source: resolveSourceTag(params.sourceTag),
  } as ParsedTradingPlan & { source: McpSourceTag };
}

/**
 * Menggabungkan revisi parsial dari MCP ke `ParsedTradingPlan` aktif yang sudah ada.
 */
export function mergeMcpTradingPlanRevision(
  existingPlan: ParsedTradingPlan,
  params: Record<string, any>
): ParsedTradingPlan & { source: McpSourceTag } {
  const draft = planToFormDraft(existingPlan, existingPlan.symbol || 'BTCUSDT');

  if (typeof params.direction === 'string' && params.direction.trim()) {
    draft.bias = normalizeMcpPlanBias(params.direction);
  }
  if (typeof params.entry === 'number' && Number.isFinite(params.entry) && params.entry > 0) {
    if (typeof params.entry2 === 'number' && Number.isFinite(params.entry2) && params.entry2 > 0) {
      draft.entryMode = 'dual';
      draft.e1Price = String(params.entry);
      draft.e2Price = String(params.entry2);
      draft.entry = String(params.entry);
    } else if (draft.entryMode === 'dual') {
      draft.e1Price = String(params.entry);
      draft.entry = String(params.entry);
    } else {
      draft.entry = String(params.entry);
    }
  } else if (
    typeof params.entry2 === 'number' &&
    Number.isFinite(params.entry2) &&
    params.entry2 > 0
  ) {
    draft.entryMode = 'dual';
    if (!draft.e1Price && draft.entry) draft.e1Price = draft.entry;
    draft.e2Price = String(params.entry2);
  }

  applyTargetsAndConfluencesToDraft(draft, params);

  const rebuilt = buildParsedPlanFromFormDraft(draft);
  assertValidMcpPlan(rebuilt);
  return {
    ...rebuilt,
    id: (existingPlan as any).id,
    symbol: existingPlan.symbol,
    source: resolveSourceTag(params.sourceTag),
  } as ParsedTradingPlan & { source: McpSourceTag };
}

/**
 * Pengelola `MCP Live State Mirror` ter-throttle (default maks ~3.3 Hz) dan listener IPC on-demand.
 */
export class McpBridgeController {
  private readonly throttleMs: number;
  private readonly invokeFn: InvokeFn;
  private readonly listenFn: ListenFn;
  private readonly isTauriFn: () => boolean;

  private host: McpBridgeHostPort | null = null;
  private unlisten: (() => void) | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSyncAt = 0;
  private disposed = false;

  constructor(options: McpBridgeControllerOptions = {}) {
    this.throttleMs = options.throttleMs ?? 300;
    this.invokeFn = options.invokeFn ?? defaultInvoke;
    this.listenFn = options.listenFn ?? defaultListen;
    this.isTauriFn = options.isTauriFn ?? isTauriEnvironment;
  }

  /** Memulai pendengar event `mcp-frontend-request` dan mengirim snapshot awal. */
  public async attach(host: McpBridgeHostPort): Promise<void> {
    this.disposed = false;
    this.host = host;

    if (!this.isTauriFn()) {
      return;
    }

    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }

    this.unlisten = await this.listenFn('mcp-frontend-request', (ev) => {
      void this.handleFrontendRequest(ev.payload);
    });

    this.scheduleSync(true);
  }

  /** Menjadwalkan sinkronisasi snapshot live ke Rust secara ter-throttle (2-4 Hz). */
  public scheduleSync(immediate = false): void {
    if (this.disposed || !this.host || !this.isTauriFn()) {
      return;
    }

    const now = Date.now();
    const elapsed = now - this.lastSyncAt;
    if (immediate || elapsed >= this.throttleMs) {
      if (this.syncTimer) {
        clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      this.flushSync();
      return;
    }

    if (!this.syncTimer) {
      const waitMs = Math.max(20, this.throttleMs - elapsed);
      this.syncTimer = setTimeout(() => {
        this.syncTimer = null;
        this.flushSync();
      }, waitMs);
    }
  }

  private flushSync(): void {
    if (this.disposed || !this.host || !this.isTauriFn()) {
      return;
    }
    this.lastSyncAt = Date.now();
    try {
      const snapshot = this.host.readLiveSnapshot();
      void this.invokeFn('sync_mcp_live_state', { snapshot }).catch(() => {
        // Abaikan error saat shutdown / HMR
      });
    } catch {
      // Jangan mengganggu loop rendering utama jika snapshot belum siap
    }
  }

  /** Memproses permintaan on-demand dari Rust MCP Server dan membalas lewat `resolve_mcp_frontend_response`. */
  public async handleFrontendRequest(req: McpFrontendRequestPayload): Promise<void> {
    if (!req?.reqId) return;

    try {
      const data = await this.dispatchAction(req.action, req.params || {});
      await this.invokeFn('resolve_mcp_frontend_response', {
        reqId: req.reqId,
        ok: true,
        data,
        error: null,
      });
    } catch (err: any) {
      await this.invokeFn('resolve_mcp_frontend_response', {
        reqId: req.reqId,
        ok: false,
        data: null,
        error: err?.message || String(err),
      }).catch(() => {});
    }
  }

  private async dispatchAction(action: string, params: Record<string, any>): Promise<unknown> {
    const host = this.host;
    if (!host) {
      throw new Error('MCP frontend host belum terpasang.');
    }

    const snap = host.readLiveSnapshot();

    switch (action) {
      case 'fetch_ohlcv': {
        const symbol = String(params.symbol || snap.symbol || '').trim();
        const providerId = params.providerId ? String(params.providerId).trim() : snap.providerId;
        const timeframe = String(params.timeframe || snap.timeframe || '1h').trim();
        const limit = Math.min(1000, Math.max(1, Number(params.limit || 200)));

        const candles = host.fetchOhlcv
          ? await host.fetchOhlcv(symbol, providerId, timeframe, limit)
          : await marketFeed.getCandles(
              providerId ? `${providerId}:${symbol}` : symbol,
              timeframe,
              limit
            );
        return {
          symbol,
          providerId,
          timeframe,
          candles,
        };
      }

      case 'get_derivatives_telemetry': {
        const sym = params.symbol ? String(params.symbol).trim() : snap.symbol;
        const prov = params.providerId ? String(params.providerId).trim() : snap.providerId;
        if (host.getDerivativesTelemetry) {
          return await host.getDerivativesTelemetry(sym, prov);
        }
        const current = derivativesTelemetryService.getSnapshot();
        if (
          current &&
          current.symbol.toUpperCase() === sym.toUpperCase() &&
          current.providerId.toLowerCase() === prov.toLowerCase()
        ) {
          return current;
        }
        return await derivativesTelemetryService.fetchSnapshot(sym, prov);
      }

      case 'list_macro_events': {
        const scope = params.scope as 'us_crypto' | 'all' | 'major' | undefined;
        const category = params.category as
          | 'all'
          | 'macro'
          | 'central_bank'
          | 'inflation'
          | 'employment'
          | undefined;
        const impact = params.impact ? String(params.impact).toLowerCase() : undefined;

        const baseEvents = host.listMacroEvents
          ? host.listMacroEvents(scope, category, impact)
          : filterMacroEvents(macroEventsService.getEvents(), {
              scope: scope || 'us_crypto',
              category: category || 'all',
            });

        const filtered = impact
          ? baseEvents.filter((ev: any) => String(ev?.impact || '').toLowerCase() === impact)
          : baseEvents;

        return {
          count: filtered.length,
          events: filtered,
        };
      }

      case 'search_symbols': {
        const query = String(params.query || '').trim();
        const providerId = params.providerId ? String(params.providerId).trim() : undefined;
        const limit = Math.min(50, Math.max(1, Number(params.limit || 20)));
        const raw = host.searchSymbols
          ? await host.searchSymbols(query, providerId, limit)
          : await marketFeed.searchSymbols(
              query,
              providerId ? ({ providerId } as any) : undefined
            );
        return {
          query,
          results: Array.isArray(raw) ? raw.slice(0, limit) : [],
        };
      }

      case 'list_active_indicators': {
        const cellIndex =
          typeof params.cellIndex === 'number' ? params.cellIndex : snap.activeCellIndex;
        const indicators = host.listActiveIndicators
          ? host.listActiveIndicators(cellIndex)
          : snap.indicators;
        return {
          cellIndex,
          symbol: snap.symbol,
          providerId: snap.providerId,
          timeframe: snap.timeframe,
          indicators,
          stale: false,
        };
      }

      case 'get_pine_strategy_report': {
        const cellIndex =
          typeof params.cellIndex === 'number' ? params.cellIndex : snap.activeCellIndex;
        const includeTrades = Boolean(params.includeTrades);
        const report = host.getPineStrategyReport
          ? host.getPineStrategyReport(cellIndex, includeTrades)
          : snap.strategyReport;
        if (!report) {
          return {
            available: false,
            cellIndex,
            message: 'Tidak ada strategi Pine aktif dengan laporan backtest.',
          };
        }
        return report;
      }

      case 'get_active_trading_plans': {
        const cellIndex =
          typeof params.cellIndex === 'number' ? params.cellIndex : snap.activeCellIndex;
        const activePlans = host.getActiveTradingPlans
          ? host.getActiveTradingPlans(cellIndex)
          : snap.activePlans;
        return {
          cellIndex,
          symbol: snap.symbol,
          providerId: snap.providerId,
          timeframe: snap.timeframe,
          activePlans,
          stale: false,
        };
      }

      case 'list_chart_drawings': {
        const drawings = host.listChartDrawings
          ? host.listChartDrawings(params)
          : snap.drawings;
        return {
          workspaceId: params.workspaceId || snap.workspaceId,
          providerId: params.providerId || snap.providerId,
          symbol: params.symbol || snap.symbol,
          timeframe: params.timeframe || snap.timeframe,
          drawings,
          stale: false,
        };
      }

      case 'capture_chart_snapshot': {
        if (!host.captureChartSnapshot) {
          throw new Error('Kanvas chart snapshot belum tersedia.');
        }
        const scope: 'active' | 'all' = params.scope === 'all' ? 'all' : 'active';
        const includeThesis = Boolean(params.includeThesis);
        const branded = Boolean(params.branded);
        const requestedScale: 1 | 2 = Number(params.scale) === 2 ? 2 : 1;

        let captured = await host.captureChartSnapshot({
          scope,
          includeThesis,
          branded,
          scale: requestedScale,
        });
        let cleanB64 = String(captured.imageBase64 || '').replace(/^data:image\/png;base64,/, '');

        // Jika skala 2x melebihi batas 2 MB, otomatis turunkan ke skala 1x
        if (estimateBase64ByteLength(cleanB64) > MAX_MCP_SNAPSHOT_BYTES && requestedScale === 2) {
          captured = await host.captureChartSnapshot({
            scope,
            includeThesis,
            branded,
            scale: 1,
          });
          cleanB64 = String(captured.imageBase64 || '').replace(/^data:image\/png;base64,/, '');
        }

        const byteLen = estimateBase64ByteLength(cleanB64);
        if (!cleanB64 || byteLen > MAX_MCP_SNAPSHOT_BYTES) {
          throw new Error(
            `Ukuran PNG snapshot (${byteLen} byte) melebihi batas maksimal 2 MB.`
          );
        }

        return {
          ...captured,
          imageBase64: cleanB64,
        };
      }

      case 'validate_pine_script': {
        const code = String(params.code || '');
        const symbol = params.symbol ? String(params.symbol) : snap.symbol;
        const timeframe = params.timeframe ? String(params.timeframe) : snap.timeframe;
        if (host.validatePineScript) {
          return await host.validatePineScript({ code, symbol, timeframe });
        }
        return await validateAndDryRunPineScript({
          code,
          symbol,
          timeframe,
        });
      }

      case 'focus_chart_symbol': {
        if (!host.focusChartSymbol) {
          throw new Error('Kontrol navigasi simbol MCP belum tersedia.');
        }
        return await host.focusChartSymbol({
          symbol: String(params.symbol || '').trim(),
          timeframe: params.timeframe ? String(params.timeframe).trim() : undefined,
          providerId: params.providerId ? String(params.providerId).trim() : undefined,
          cellIndex: typeof params.cellIndex === 'number' ? params.cellIndex : undefined,
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'set_chart_viewport': {
        if (!host.setChartViewport) {
          throw new Error('Kontrol viewport chart MCP belum tersedia.');
        }
        return await host.setChartViewport({
          action: String(params.action || '').trim(),
          from: typeof params.from === 'number' ? params.from : undefined,
          to: typeof params.to === 'number' ? params.to : undefined,
          preset: params.preset ? String(params.preset).trim() : undefined,
          barSpacing: typeof params.barSpacing === 'number' ? params.barSpacing : undefined,
          cellIndex: typeof params.cellIndex === 'number' ? params.cellIndex : undefined,
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'manage_chart_indicators': {
        if (!host.manageChartIndicators) {
          throw new Error('Kontrol indikator MCP belum tersedia.');
        }
        return await host.manageChartIndicators({
          action: String(params.action || '').trim(),
          indicatorType: params.indicatorType ? String(params.indicatorType).trim() : undefined,
          indicatorId: params.indicatorId ? String(params.indicatorId).trim() : undefined,
          inputs:
            params.inputs && typeof params.inputs === 'object'
              ? (params.inputs as Record<string, any>)
              : undefined,
          visible: typeof params.visible === 'boolean' ? params.visible : undefined,
          cellIndex: typeof params.cellIndex === 'number' ? params.cellIndex : undefined,
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'add_chart_drawings': {
        if (!host.addChartDrawings) {
          throw new Error('Kontrol coretan kanvas MCP belum tersedia.');
        }
        const drawings = Array.isArray(params.drawings) ? params.drawings : [];
        if (drawings.length === 0 || drawings.length > MAX_MCP_DRAWING_BATCH) {
          throw new Error(`Jumlah coretan per batch harus 1..${MAX_MCP_DRAWING_BATCH}.`);
        }
        return await host.addChartDrawings({
          drawings,
          tag: params.tag ? String(params.tag).trim() : undefined,
          cellIndex: typeof params.cellIndex === 'number' ? params.cellIndex : undefined,
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'update_chart_drawing': {
        if (!host.updateChartDrawing) {
          throw new Error('Kontrol pembaruan coretan MCP belum tersedia.');
        }
        return await host.updateChartDrawing({
          id: String(params.id || '').trim(),
          anchors: Array.isArray(params.anchors) ? params.anchors : undefined,
          price: typeof params.price === 'number' ? params.price : undefined,
          style:
            params.style && typeof params.style === 'object'
              ? (params.style as Record<string, any>)
              : undefined,
          text: params.text,
          visible: typeof params.visible === 'boolean' ? params.visible : undefined,
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'remove_chart_drawings': {
        if (!host.removeChartDrawings) {
          throw new Error('Kontrol penghapusan coretan MCP belum tersedia.');
        }
        return await host.removeChartDrawings({
          ids: Array.isArray(params.ids) ? params.ids.map(String) : undefined,
          clearAiOnly: Boolean(params.clearAiOnly),
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'create_trading_plan': {
        if (!host.createTradingPlan) {
          throw new Error('Kontrol Trading Plan MCP belum tersedia.');
        }
        return await host.createTradingPlan(params);
      }

      case 'update_trading_plan': {
        if (!host.updateTradingPlan) {
          throw new Error('Kontrol pembaruan Trading Plan MCP belum tersedia.');
        }
        return await host.updateTradingPlan(params);
      }

      case 'remove_trading_plan': {
        if (!host.removeTradingPlan) {
          throw new Error('Kontrol penghapusan Trading Plan MCP belum tersedia.');
        }
        return await host.removeTradingPlan({
          planId: params.planId ? String(params.planId).trim() : undefined,
          aiOnly: params.aiOnly !== false,
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'create_price_alert': {
        if (!host.createPriceAlert) {
          throw new Error('Kontrol Price Alert MCP belum tersedia.');
        }
        return await host.createPriceAlert({
          symbol: String(params.symbol || '').trim(),
          targetPrice: Number(params.targetPrice),
          condition: params.condition ? String(params.condition).trim() : undefined,
          frequency: params.frequency ? String(params.frequency).trim() : undefined,
          label: params.label ? String(params.label).trim() : undefined,
          planId: params.planId ? String(params.planId).trim() : undefined,
          planRole: params.planRole ? String(params.planRole).trim() : undefined,
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      case 'delete_price_alert': {
        if (!host.deletePriceAlert) {
          throw new Error('Kontrol penghapusan Price Alert MCP belum tersedia.');
        }
        return await host.deletePriceAlert({
          id: String(params.id || '').trim(),
          sourceTag: resolveSourceTag(params.sourceTag),
        });
      }

      default:
        throw new Error(`Aksi MCP frontend tidak dikenal: ${action}`);
    }
  }

  /** Mengirim event perubahan resource ke Rust EventBus secara aman (no-op di mode web). */
  public emitDomainEvent(
    eventType: 'resource_updated' | 'resources_list_changed',
    uri?: string
  ): void {
    if (this.disposed || !this.isTauriFn()) {
      return;
    }
    void emitMcpDomainEvent(eventType, uri, this.invokeFn).catch(() => {});
  }

  /** Melepaskan seluruh listener dan timer saat komponen utama dihancurkan. */
  public dispose(): void {
    this.disposed = true;
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
    this.host = null;
  }
}

export const mcpBridge = new McpBridgeController();
