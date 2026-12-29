/**
 * Facade ringan (`< 1 KB` runtime) di antara `+page.svelte` dan subsistem Local MCP Bridge.
 * Menjamin 0 parse/load `mcpBridgeService`, `mcpHostAdapter`, `planParserService`, maupun
 * `pineValidationService` saat MCP nonaktif (default ADR-0034), sambil menjaga call site
 * sinkron `O(1)` di jalur reaktif panas.
 */

import type { McpBridgeHostDeps } from './mcpHostAdapter';
import type { McpBridgeHostPort, McpSourceTag } from './mcpBridgeService';

export interface McpRuntimeModules {
  mcpBridge: {
    attach: (host: McpBridgeHostPort) => Promise<void>;
    emitDomainEvent: (kind: 'resource_updated' | 'resources_list_changed', uri?: string) => void;
    scheduleSync: () => void;
    dispose: () => void;
  };
  createMcpBridgeHost: (deps: McpBridgeHostDeps) => McpBridgeHostPort;
  clearMcpDrawingsOnCanvas: (source?: McpSourceTag | 'all') => number;
}

export interface McpBootFacadeDeps {
  loadRuntime?: () => Promise<McpRuntimeModules>;
}

export interface McpBootFacade {
  /** Memeriksa apakah runtime MCP penuh sudah terpasang. */
  readonly isAttached: boolean;
  /** Memasang runtime MCP penuh secara lazy hanya saat MCP aktif (atau status Rust = enabled). */
  attachIfEnabled(
    getHostDeps: () => McpBridgeHostDeps,
    checkEnabled: () => Promise<boolean>
  ): Promise<boolean>;
  /** Memasang runtime memakai penyedia host deps terakhir jika pengguna mengaktifkan MCP belakangan. */
  ensureAttached(): Promise<boolean>;
  /** O(1) synchronous no-op bila MCP belum attached; meneruskan ke mcpBridge bila sudah attached. */
  emitDomainEvent(kind: 'resource_updated' | 'resources_list_changed', uri?: string): void;
  /** O(1) synchronous no-op bila MCP belum attached; meneruskan ke mcpBridge.scheduleSync() bila attached. */
  scheduleSync(): void;
  /** Menghapus drawing MCP/Rembug secara sinkron bila runtime sudah dimuat, atau 0 bila belum. */
  clearMcpDrawingsSync(source?: McpSourceTag | 'all'): number;
  /** Menghapus drawing MCP/Rembug; lazy-load on-demand bila runtime belum dimuat. */
  clearMcpDrawings(source?: McpSourceTag | 'all'): Promise<number>;
  /** Membersihkan runtime bila sudah terpasang; no-op bila belum pernah dimuat. */
  dispose(): void;
}

async function defaultLoadRuntime(): Promise<McpRuntimeModules> {
  const [bridgeMod, adapterMod] = await Promise.all([
    import('./mcpBridgeService'),
    import('./mcpHostAdapter'),
  ]);
  return {
    mcpBridge: bridgeMod.mcpBridge,
    createMcpBridgeHost: adapterMod.createMcpBridgeHost,
    clearMcpDrawingsOnCanvas: adapterMod.clearMcpDrawingsOnCanvas,
  };
}

export function createMcpBootFacade(deps: McpBootFacadeDeps = {}): McpBootFacade {
  const loadRuntime = deps.loadRuntime ?? defaultLoadRuntime;

  let runtime: McpRuntimeModules | null = null;
  let loadPromise: Promise<McpRuntimeModules> | null = null;
  let attachPromise: Promise<boolean> | null = null;
  let storedGetHostDeps: (() => McpBridgeHostDeps) | null = null;
  let attached = false;

  const ensureModulesLoaded = (): Promise<McpRuntimeModules> => {
    if (runtime) return Promise.resolve(runtime);
    if (!loadPromise) {
      loadPromise = loadRuntime()
        .then((mod) => {
          runtime = mod;
          return mod;
        })
        .catch((err) => {
          loadPromise = null;
          throw err;
        });
    }
    return loadPromise;
  };

  const attachWithStoredDeps = (getHostDeps: () => McpBridgeHostDeps): Promise<boolean> => {
    if (attached) return Promise.resolve(true);
    if (attachPromise) return attachPromise;

    attachPromise = (async () => {
      const mod = await ensureModulesLoaded();
      await mod.mcpBridge.attach(mod.createMcpBridgeHost(getHostDeps()));
      attached = true;
      return true;
    })().finally(() => {
      attachPromise = null;
    });

    return attachPromise;
  };

  return {
    get isAttached() {
      return attached;
    },

    async attachIfEnabled(getHostDeps, checkEnabled) {
      storedGetHostDeps = getHostDeps;
      if (attached) return true;
      const enabled = await checkEnabled();
      if (!enabled) return false;
      return attachWithStoredDeps(getHostDeps);
    },

    async ensureAttached() {
      if (attached) return true;
      if (!storedGetHostDeps) return false;
      return attachWithStoredDeps(storedGetHostDeps);
    },

    emitDomainEvent(kind, uri) {
      if (!attached || !runtime) return;
      runtime.mcpBridge.emitDomainEvent(kind, uri);
    },

    scheduleSync() {
      if (!attached || !runtime) return;
      runtime.mcpBridge.scheduleSync();
    },

    clearMcpDrawingsSync(source = 'mcp') {
      if (!runtime) return 0;
      return runtime.clearMcpDrawingsOnCanvas(source);
    },

    async clearMcpDrawings(source = 'mcp') {
      const mod = await ensureModulesLoaded();
      return mod.clearMcpDrawingsOnCanvas(source);
    },

    dispose() {
      if (!attached || !runtime) return;
      attached = false;
      runtime.mcpBridge.dispose();
    },
  };
}

/** Singleton bersama antara `+page.svelte` dan `McpTab.svelte`. */
export const mcpBootFacade = createMcpBootFacade();
