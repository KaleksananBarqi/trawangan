/**
 * Deep Module Pengelola State Machine & Siklus Hidup Workspace (WorkspaceSession)
 *
 * Mengonsolidasikan state aktif Workspace, status pemuatan, toggle auto-save,
 * fingerprint dirty-checking, serta seluruh operasi siklus hidup (bootstrap, save,
 * saveAs, newWorkspace, loadWorkspace, triggerAutoSave, exitFlush) di atas port
 * chart, plan, shell, dan persistensi yang sudah ada.
 */

import type {
  ActiveIndicatorInfo,
  MultiChartSyncConfig,
  SavedWorkspace,
  Timeframe,
} from '../types/market';
import { storage } from './persistence';
import type { IPersistenceService } from './persistence/types';
import { computeWorkspaceFingerprint } from './persistence/workspaceService';
import { sharedSeriesCachePool } from './seriesCachePool';
import {
  WorkspaceAutoSaveCoordinator,
  buildWorkspaceSnapshotPayload,
  clearPendingWorkspaceBackup,
  executeExitFlush,
  executeWorkspaceLoadPipeline,
  resolvePendingWorkspaceOverride,
  resolveStartupWorkspaceAction,
  type PendingStorageAdapter,
  type WorkspaceChartPort,
  type WorkspaceLoadResult,
  type WorkspacePlanPort,
  type WorkspaceShellPort,
  type WorkspaceSnapshotPayload,
} from './workspaceLifecycle';

export interface WorkspaceSessionState {
  activeWorkspace: SavedWorkspace | null;
  isLoading: boolean;
  isAutoSaveEnabled: boolean;
  savedFingerprint: string;
}

export interface WorkspaceSessionContext {
  symbol: string;
  timeframe: Timeframe | string;
  layout: string;
  providerId: string;
  showVolume?: boolean;
  syncConfig?: MultiChartSyncConfig;
  fallbackIndicators?: ActiveIndicatorInfo[];
  activeRightDockPanel?: string | null;
}

export type WorkspaceSessionPersistencePort = Pick<
  IPersistenceService,
  | 'loadWorkspaces'
  | 'saveWorkspace'
  | 'cloneWorkspaceDrawings'
  | 'getLastActiveWorkspaceIdSync'
  | 'setLastActiveWorkspaceId'
  | 'flushDrawings'
>;

export interface WorkspaceSessionDeps {
  persistence?: WorkspaceSessionPersistencePort;
  pendingStorage?: PendingStorageAdapter | null;
  getChart: () => WorkspaceChartPort | null;
  plan: WorkspacePlanPort;
  shell?: WorkspaceShellPort;
  readContext: () => WorkspaceSessionContext;
  onProviderChange: (providerId: string) => Promise<void>;
  onSymbolChange: (symbol: string, providerId?: string) => Promise<void>;
  onTimeframeChange: (timeframe: Timeframe | string) => void;
  onLayoutChange: (layout: string) => void;
  onSyncConfigChange?: (config: MultiChartSyncConfig) => void;
  onShowVolumeChange?: (show: boolean) => void;
  onPriceStyleChange?: (style: string) => void;
  onCfdPriceSideChange?: (side: 'bid' | 'ask') => void;
  onSyncIndicators: () => void;
  onAutoSavePreferenceChange?: (enabled: boolean) => void;
  onLog?: (message: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
  initialAutoSaveEnabled?: boolean;
  debounceMs?: number;
}

export interface WorkspaceBootstrapOptions {
  autoLoadLastWorkspace?: boolean;
  initialDelayMs?: number;
  retryDelayMs?: number;
  maxRetries?: number;
}

interface CommitWorkspaceSnapshotOptions {
  name: string;
  targetId?: string;
  prevWsId: string;
  logContext: string;
  requireChartReady?: boolean;
  logSuccess?: boolean;
}

export class WorkspaceSession {
  private readonly deps: WorkspaceSessionDeps;
  private readonly persistence: WorkspaceSessionPersistencePort;
  private readonly pendingStorage: PendingStorageAdapter | null | undefined;
  private readonly coordinator: WorkspaceAutoSaveCoordinator;

  private activeWorkspace: SavedWorkspace | null = null;
  private isLoading = false;
  private isAutoSaveEnabled: boolean;
  private isClosing = false;
  private isDisposed = false;

  private listeners = new Set<(state: WorkspaceSessionState) => void>();
  private startupTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor(deps: WorkspaceSessionDeps) {
    this.deps = deps;
    this.persistence = deps.persistence ?? storage;
    this.pendingStorage = deps.pendingStorage;
    this.isAutoSaveEnabled = deps.initialAutoSaveEnabled ?? true;

    this.coordinator = new WorkspaceAutoSaveCoordinator({
      debounceMs: deps.debounceMs ?? 1500,
      onSave: async (input) => {
        if (
          !this.isAutoSaveEnabled ||
          this.isLoading ||
          this.isDisposed ||
          !this.activeWorkspace
        ) {
          return;
        }
        const saved = await this.persistence.saveWorkspace(input as any);
        if (this.isDisposed) return saved;
        this.activeWorkspace = saved;
        if (saved?.id) {
          await this.persistence.setLastActiveWorkspaceId(saved.id);
          if (!this.isClosing) {
            clearPendingWorkspaceBackup(saved.id, this.pendingStorage);
          }
        }
        this.notify();
        return saved;
      },
      onError: (err) => {
        console.warn('Auto-save workspace gagal:', err);
        this.deps.onLog?.(
          `Auto-save workspace gagal: ${err instanceof Error ? err.message : String(err)}`,
          'error'
        );
      },
    });
  }

  public getState(): WorkspaceSessionState {
    return {
      activeWorkspace: this.activeWorkspace,
      isLoading: this.isLoading,
      isAutoSaveEnabled: this.isAutoSaveEnabled,
      savedFingerprint: this.coordinator.getSavedFingerprint(),
    };
  }

  public subscribe(listener: (state: WorkspaceSessionState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setAutoSaveEnabled(enabled: boolean): void {
    if (this.isAutoSaveEnabled === enabled) return;
    this.isAutoSaveEnabled = enabled;
    if (!enabled) {
      this.coordinator.cancel();
    }
    this.notify();
  }

  public toggleAutoSave(): boolean {
    this.isAutoSaveEnabled = !this.isAutoSaveEnabled;
    if (!this.isAutoSaveEnabled) {
      this.coordinator.cancel();
    }
    this.deps.onAutoSavePreferenceChange?.(this.isAutoSaveEnabled);
    this.deps.onLog?.(
      `Auto-save workspace: ${this.isAutoSaveEnabled ? 'AKTIF' : 'NONAKTIF'}`,
      'info'
    );
    this.notify();
    return this.isAutoSaveEnabled;
  }

  /**
   * Memuat workspace terakhir saat startup (termasuk pemulihan pending backup ADR-0023/0026)
   * atau membuat Default Workspace otomatis bagi pengguna baru.
   */
  public async bootstrap(options: WorkspaceBootstrapOptions = {}): Promise<void> {
    const {
      autoLoadLastWorkspace = true,
      initialDelayMs = 400,
      retryDelayMs = 250,
      maxRetries = 10,
    } = options;

    try {
      const workspaces = await this.persistence.loadWorkspaces();
      if (this.isDisposed) return;

      const lastWorkspaceId = this.persistence.getLastActiveWorkspaceIdSync();
      const action = resolveStartupWorkspaceAction({
        workspaces,
        lastWorkspaceId,
        autoLoadLastWorkspace,
      });

      if (action.kind === 'load') {
        const target = action.workspace;
        const { workspace: recoveredWs, usedPending } = resolvePendingWorkspaceOverride(
          target,
          target.id,
          this.pendingStorage
        );
        if (usedPending) {
          try {
            await this.persistence.saveWorkspace(recoveredWs as any);
          } catch (_) {}
        }
        if (this.isDisposed) return;

        if (initialDelayMs > 0) {
          this.scheduleTimer(() => {
            if (this.isDisposed) return;
            void this.loadWorkspace(recoveredWs).catch((err) => {
              console.warn('[Startup] Gagal auto-load workspace terakhir:', err);
            });
          }, initialDelayMs);
        } else {
          await this.loadWorkspace(recoveredWs).catch((err) => {
            console.warn('[Startup] Gagal auto-load workspace terakhir:', err);
          });
        }
      } else if (action.kind === 'bootstrap_default') {
        const runBootstrapDefault = async () => {
          if (this.isDisposed || this.activeWorkspace || !this.deps.getChart()) return;
          try {
            await this.commitWorkspaceSnapshot({
              name: action.defaultName,
              prevWsId: 'default_workspace',
              logContext: 'sebelum bootstrap Default Workspace',
              requireChartReady: true,
              logSuccess: false,
            });
          } catch (err) {
            console.warn('[Startup] Gagal membuat Default Workspace otomatis:', err);
          }
        };

        if (initialDelayMs <= 0 && this.deps.getChart()) {
          await runBootstrapDefault();
          return;
        }

        const attemptBootstrapDefault = (attempt: number) => {
          this.scheduleTimer(async () => {
            if (this.isDisposed || this.activeWorkspace) return;
            if (!this.deps.getChart()) {
              if (attempt < maxRetries) {
                attemptBootstrapDefault(attempt + 1);
              }
              return;
            }
            await runBootstrapDefault();
          }, attempt === 0 ? initialDelayMs : retryDelayMs);
        };

        attemptBootstrapDefault(0);
      }
    } catch (err) {
      console.warn('[Startup] Gagal memuat daftar workspace:', err);
    }
  }

  /**
   * Menyimpan workspace aktif atau menimpa workspace target sesuai invariant tunggal.
   */
  public async save(name: string, overwriteId?: string): Promise<boolean> {
    this.coordinator.cancel();
    const prevWsId = this.activeWorkspace?.id || 'default_workspace';
    const targetId =
      overwriteId ||
      (this.activeWorkspace?.name.trim().toLowerCase() === name.trim().toLowerCase()
        ? this.activeWorkspace.id
        : undefined);

    try {
      const saved = await this.commitWorkspaceSnapshot({
        name,
        targetId,
        prevWsId,
        logContext: `sebelum menyimpan workspace "${name}"`,
        logSuccess: true,
      });
      return Boolean(saved);
    } catch (err) {
      console.warn('[SaveWorkspace] Gagal menyimpan workspace:', err);
      this.deps.onLog?.(
        `Gagal menyimpan workspace "${name}": ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return false;
    }
  }

  /**
   * Menduplikasi kondisi chart & drawings aktif ke workspace baru (Save As).
   */
  public async saveAs(name: string): Promise<boolean> {
    this.coordinator.cancel();
    const prevWsId = this.activeWorkspace?.id || 'default_workspace';

    try {
      const saved = await this.commitWorkspaceSnapshot({
        name,
        targetId: undefined,
        prevWsId,
        logContext: `sebelum Save As workspace "${name}"`,
        logSuccess: true,
      });
      return Boolean(saved);
    } catch (err) {
      console.warn('[SaveWorkspace] Gagal menyimpan workspace:', err);
      this.deps.onLog?.(
        `Gagal menyimpan workspace "${name}": ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return false;
    }
  }

  /**
   * Melepas workspace aktif, mengosongkan kanvas rencana & gambar, dan mereset fingerprint.
   */
  public async newWorkspace(): Promise<void> {
    this.coordinator.cancel();
    this.coordinator.setSavedFingerprint('');
    await this.flushDrawingsSafe('sebelum membuat workspace baru');
    this.activeWorkspace = null;

    try {
      await this.persistence.setLastActiveWorkspaceId(null);
    } catch (err) {
      this.deps.onLog?.(
        `Gagal membersihkan referensi workspace aktif terakhir: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }

    this.deps.plan.setWorkspaceId('default_workspace');
    this.deps.plan.clearCanvasVisuals?.();
    this.deps.plan.clearAllPlans();
    // Bebaskan cache efemeral lintas provider tanpa menyentuh Bucket C localStorage makro
    sharedSeriesCachePool.flushWorkspaceEphemeralCaches();
    this.deps.onPriceStyleChange?.('candles');
    this.deps.onCfdPriceSideChange?.('bid');
    this.deps.onLog?.(
      'Workspace aktif dilepas. Siap menyetel tata letak atau indikator untuk workspace baru.',
      'info'
    );
    this.notify();
  }

  /**
   * Memuat workspace tersimpan melalui pipeline atomik sambil menahan pemicu auto-save ganda.
   */
  public async loadWorkspace(workspace: SavedWorkspace): Promise<WorkspaceLoadResult | null> {
    this.coordinator.cancel();
    await this.flushDrawingsSafe(`sebelum memuat workspace "${workspace.name}"`);
    // Bebaskan cache efemeral workspace sebelumnya sebelum seri workspace baru dimuat
    sharedSeriesCachePool.flushWorkspaceEphemeralCaches();
    this.isLoading = true;
    this.notify();

    try {
      this.activeWorkspace = workspace;
      if (workspace?.priceStyle) {
        this.deps.onPriceStyleChange?.(workspace.priceStyle);
      }
      this.deps.onCfdPriceSideChange?.(workspace?.cfdPriceSide === 'ask' ? 'ask' : 'bid');
      if (workspace?.id) {
        await this.persistence.setLastActiveWorkspaceId(workspace.id);
        if (!this.isClosing) {
          clearPendingWorkspaceBackup(workspace.id, this.pendingStorage);
        }
      }

      const chart = this.deps.getChart();
      if (!chart) {
        this.deps.onLog?.('ChartSessionController belum siap untuk memuat workspace.', 'warn');
        return null;
      }

      const ctx = this.deps.readContext();
      const res = await executeWorkspaceLoadPipeline({
        workspace,
        chart,
        plan: this.deps.plan,
        shell: this.deps.shell,
        activeProviderId: ctx.providerId,
        onProviderChange: async (pId) => {
          if (workspace.providerId) {
            await this.deps.onProviderChange(pId || workspace.providerId);
          }
        },
        onSymbolChange: async (sym) => {
          await this.deps.onSymbolChange(sym || workspace.symbol, workspace.providerId);
        },
        onTimeframeChange: this.deps.onTimeframeChange,
        onLayoutChange: this.deps.onLayoutChange,
        onSyncConfigChange: this.deps.onSyncConfigChange,
        onShowVolumeChange: this.deps.onShowVolumeChange,
        onSyncIndicators: this.deps.onSyncIndicators,
        onLog: this.deps.onLog,
      });

      this.coordinator.setSavedFingerprint(res.fingerprint);
      return res;
    } catch (err) {
      console.warn('Gagal memuat workspace:', err);
      this.deps.onLog?.(
        `Gagal memuat workspace: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
      return null;
    } finally {
      this.isLoading = false;
      this.notify();
    }
  }

  /**
   * Menjadwalkan auto-save ber-debounce bila workspace aktif dimuat dan tidak dalam proses pemuatan.
   */
  public triggerAutoSave(): void {
    if (
      !this.isAutoSaveEnabled ||
      this.isLoading ||
      this.isDisposed ||
      !this.activeWorkspace ||
      !this.deps.getChart()
    ) {
      return;
    }
    const wsName = this.activeWorkspace.name;
    const wsId = this.activeWorkspace.id;
    this.coordinator.triggerDeferred(() => this.buildPayload(wsName, wsId));
  }

  /**
   * Menulis backup sinkron sebelum keluar aplikasi lalu menguras gambar dan antrian auto-save.
   */
  public async exitFlush(): Promise<{ pendingWritten: boolean; flushed: boolean }> {
    this.isClosing = true;
    return executeExitFlush({
      flushDrawings: () => this.persistence.flushDrawings(),
      buildSnapshot: () => {
        if (!this.isAutoSaveEnabled || !this.activeWorkspace || !this.deps.getChart()) {
          return null;
        }
        return this.buildPayload(this.activeWorkspace.name, this.activeWorkspace.id);
      },
      coordinator: this.isAutoSaveEnabled ? this.coordinator : null,
      storage: this.pendingStorage,
    });
  }

  public dispose(): void {
    this.isDisposed = true;
    this.coordinator.cancel();
    for (const timer of this.startupTimers) {
      clearTimeout(timer);
    }
    this.startupTimers.clear();
    this.listeners.clear();
  }

  /**
   * Satu urutan invariant tunggal untuk menyimpan workspace baru/perubahan:
   * flush drawings -> bangun payload -> simpan ke PersistenceService -> kloning coretan jika ID berubah ->
   * perbarui activeWorkspace & last active ID -> bersihkan backup tertunda -> perbarui fingerprint.
   */
  private async commitWorkspaceSnapshot(
    options: CommitWorkspaceSnapshotOptions
  ): Promise<SavedWorkspace | null> {
    await this.flushDrawingsSafe(options.logContext);
    if (this.isDisposed) return null;
    if (options.requireChartReady && (this.activeWorkspace || !this.deps.getChart())) {
      return null;
    }

    const payload = this.buildPayload(options.name, options.targetId);
    const saved = await this.persistence.saveWorkspace(payload as any);
    if (this.isDisposed) return null;
    if (options.requireChartReady && this.activeWorkspace) {
      return null;
    }

    if (saved?.id && options.prevWsId !== saved.id) {
      try {
        await this.persistence.cloneWorkspaceDrawings(options.prevWsId, saved.id);
      } catch (err) {
        console.warn('[SaveWorkspace] Gagal menyalin drawings:', err);
        this.deps.onLog?.(
          `Workspace "${options.name}" tersimpan, tetapi gagal menyalin gambar: ${err instanceof Error ? err.message : String(err)}`,
          'warn'
        );
      }
    }

    if (this.isDisposed) return null;
    this.activeWorkspace = saved;
    if (saved?.id) {
      await this.persistence.setLastActiveWorkspaceId(saved.id);
      if (!this.isClosing) {
        clearPendingWorkspaceBackup(saved.id, this.pendingStorage);
      }
    }

    this.coordinator.setSavedFingerprint(
      computeWorkspaceFingerprint({ ...payload, id: saved?.id || payload.id })
    );
    this.notify();

    if (options.logSuccess) {
      this.deps.onLog?.(`Workspace "${options.name}" disimpan`, 'success');
    }

    return saved;
  }

  private async flushDrawingsSafe(context: string): Promise<void> {
    try {
      await this.persistence.flushDrawings();
    } catch (err) {
      this.deps.onLog?.(
        `Gagal menguras gambar ${context}: ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    }
  }

  private buildPayload(name: string, id?: string): WorkspaceSnapshotPayload {
    const ctx = this.deps.readContext();
    return buildWorkspaceSnapshotPayload({
      id,
      name,
      symbol: ctx.symbol,
      timeframe: ctx.timeframe,
      layout: ctx.layout,
      providerId: ctx.providerId,
      showVolume: ctx.showVolume,
      syncConfig: ctx.syncConfig ? { ...ctx.syncConfig } : undefined,
      chart: this.deps.getChart(),
      plan: this.deps.plan,
      fallbackIndicators: ctx.fallbackIndicators,
      activeRightDockPanel: ctx.activeRightDockPanel,
    });
  }

  private scheduleTimer(fn: () => void | Promise<void>, delayMs: number): void {
    const handle = setTimeout(() => {
      this.startupTimers.delete(handle);
      void fn();
    }, delayMs);
    this.startupTimers.add(handle);
  }

  private notify(): void {
    if (this.isDisposed) return;
    const snap = this.getState();
    this.listeners.forEach((fn) => fn(snap));
  }
}
