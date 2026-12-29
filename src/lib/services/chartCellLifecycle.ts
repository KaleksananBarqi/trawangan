/**
 * ChartCellLifecycle - Deep module pemilik tunggal seluruh timer terkelola,
 * pending condition waiters, visible-range unsubs, serta event unsubs pada ChartSessionController.
 *
 * Menjamin teardown idempoten, tahan terhadap error per-cleanup, dan nol leak pasca disposeAll().
 */

export interface LifecycleActiveCounts {
  timers: number;
  waits: number;
  rangeSubs: number;
  workspaceSubs: number;
  configSubs: number;
}

export interface ChartCellLifecycle {
  readonly isDisposed: boolean;
  scheduleTimeout(fn: () => void, delayMs: number): () => void;
  registerWaitCleanup(cleanup: () => void): () => void;
  trackVisibleRangeUnsub(unsub: () => void): () => void;
  trackWorkspaceEventUnsub(unsub: () => void): () => void;
  trackConfigChangedUnsub(unsub: () => void): () => void;
  /** Membersihkan rangeSubs dan waits saat beginWorkspaceRestore(). */
  clearPendingForRestore(): void;
  /** Melepaskan seluruh sumber daya terkelola secara idempoten dengan isolasi error per item. */
  disposeAll(): void;
  getActiveCounts(): LifecycleActiveCounts;
}

function runSafe(cleanup: () => void): void {
  try {
    cleanup();
  } catch (_) {}
}

function drainSet(set: Set<() => void>): void {
  if (set.size === 0) return;
  const snapshot = Array.from(set);
  set.clear();
  for (const fn of snapshot) {
    runSafe(fn);
  }
}

export function createChartCellLifecycle(): ChartCellLifecycle {
  let disposed = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const waits = new Set<() => void>();
  const rangeSubs = new Set<() => void>();
  const workspaceSubs = new Set<() => void>();
  const configSubs = new Set<() => void>();

  function trackInSet(set: Set<() => void>, cleanup: () => void): () => void {
    if (disposed) {
      runSafe(cleanup);
      return () => {};
    }
    set.add(cleanup);
    return () => {
      set.delete(cleanup);
    };
  }

  return {
    get isDisposed(): boolean {
      return disposed;
    },

    scheduleTimeout(fn: () => void, delayMs: number): () => void {
      if (disposed) {
        return () => {};
      }
      const handle = setTimeout(() => {
        timers.delete(handle);
        if (disposed) return;
        fn();
      }, delayMs);
      timers.add(handle);

      return () => {
        if (timers.delete(handle)) {
          clearTimeout(handle);
        }
      };
    },

    registerWaitCleanup(cleanup: () => void): () => void {
      return trackInSet(waits, cleanup);
    },

    trackVisibleRangeUnsub(unsub: () => void): () => void {
      return trackInSet(rangeSubs, unsub);
    },

    trackWorkspaceEventUnsub(unsub: () => void): () => void {
      return trackInSet(workspaceSubs, unsub);
    },

    trackConfigChangedUnsub(unsub: () => void): () => void {
      return trackInSet(configSubs, unsub);
    },

    clearPendingForRestore(): void {
      drainSet(rangeSubs);
      drainSet(waits);
    },

    disposeAll(): void {
      if (disposed) return;
      disposed = true;

      for (const handle of timers) {
        clearTimeout(handle);
      }
      timers.clear();

      drainSet(rangeSubs);
      drainSet(waits);
      drainSet(workspaceSubs);
      drainSet(configSubs);
    },

    getActiveCounts(): LifecycleActiveCounts {
      return {
        timers: timers.size,
        waits: waits.size,
        rangeSubs: rangeSubs.size,
        workspaceSubs: workspaceSubs.size,
        configSubs: configSubs.size,
      };
    },
  };
}
