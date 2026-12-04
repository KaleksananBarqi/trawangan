/**
 * DiagnosticLogService — Layanan Pencatatan Runtime, Breadcrumbs, & Persistensi Diagnostik Lokal
 *
 * Menyatukan:
 * - Penangkapan error global (window.error, unhandledrejection, console.error/warn)
 * - Penyerapan log awal (early-boot) dari `window.__trawanganEarlyLogs` di `src/app.html`
 * - Perekaman jejak aksi terakhir (breadcrumbs) & konteks state aktif untuk memudahkan pelacakan bug
 * - Deduplikasi error berulang + penyaringan data sensitif (API key/secret/token)
 * - Pengiriman batch ke backend Rust (`src-tauri/src/logger.rs`) untuk disimpan ke berkas log lokal
 */

import { isTauriEnvironment } from '../utils/tauriEnv';
import { APP_VERSION } from '../config/version';

export type DiagnosticLogLevel = 'info' | 'success' | 'warn' | 'error';
export type DiagnosticLogSource =
  | 'runtime'
  | 'promise'
  | 'console'
  | 'broker'
  | 'persistence'
  | 'chart'
  | 'rust'
  | 'app';

export interface DiagnosticContext {
  appVersion?: string;
  symbol?: string;
  providerId?: string;
  timeframe?: string;
  layout?: string;
  brokerId?: string;
}

export interface DiagnosticLogEntry {
  id: string;
  time: string;
  timestamp: string;
  level: DiagnosticLogLevel;
  source: DiagnosticLogSource;
  message: string;
  stack?: string;
  context?: DiagnosticContext;
  breadcrumbs?: string[];
  count?: number;
}

export interface DiagnosticLogSnapshot {
  entries: DiagnosticLogEntry[];
  errorCount: number;
  warnCount: number;
  breadcrumbCount: number;
}

export interface EarlyBootLogRecord {
  timestamp?: string;
  level?: string;
  source?: string;
  message?: string;
  stack?: string;
}

export interface DiagnosticLogDeps {
  isTauriFn?: () => boolean;
  invokeFn?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  nowFn?: () => number;
  appVersion?: string;
}

const MAX_ENTRIES = 250;
const MAX_BREADCRUMBS = 30;
const ERROR_BREADCRUMB_SNAPSHOT = 15;
const DEDUPE_WINDOW_MS = 1000;
const FLUSH_DEBOUNCE_MS = 350;

const SENSITIVE_KEY_RE = /(api[_-]?key|api[_-]?secret|secret|token|password|authorization|cookie)/i;
const SENSITIVE_INLINE_RE =
  /((?:api[_-]?key|api[_-]?secret|token|password|secret)\s*[:=]\s*|Bearer\s+)([^\s,;'"&]+)/gi;

function formatClockTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString('id-ID', { hour12: false });
  } catch {
    return new Date(ms).toISOString().slice(11, 19);
  }
}

/** Menyaring nilai rahasia yang mungkin muncul di pesan error atau stack. */
export function sanitizeDiagnosticText(raw: string): string {
  if (!raw) return '';
  return raw.replace(SENSITIVE_INLINE_RE, '$1[REDACTED]');
}

/** Menyaring objek konteks agar field sensitif tidak pernah tercatat ke log. */
export function sanitizeDiagnosticContext(
  ctx?: Record<string, unknown> | DiagnosticContext | null
): DiagnosticContext | undefined {
  if (!ctx || typeof ctx !== 'object') return undefined;
  const cleaned: Record<string, string> = {};
  for (const [key, val] of Object.entries(ctx)) {
    if (val === undefined || val === null || val === '') continue;
    if (SENSITIVE_KEY_RE.test(key)) {
      cleaned[key] = '[REDACTED]';
    } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      cleaned[key] = String(val);
    }
  }
  return Object.keys(cleaned).length > 0 ? (cleaned as DiagnosticContext) : undefined;
}

/** Mengekstrak pesan dan stack trace yang rapi dari error/rejection apa pun. */
export function formatDiagnosticError(
  err: unknown,
  fallback = 'Unknown runtime error'
): { message: string; stack?: string } {
  if (err === null || err === undefined) {
    return { message: fallback };
  }
  if (typeof err === 'string') {
    return { message: sanitizeDiagnosticText(err.trim() || fallback) };
  }
  if (err instanceof Error) {
    const message = sanitizeDiagnosticText(err.message || err.name || fallback);
    const stack = err.stack ? sanitizeDiagnosticText(String(err.stack)) : undefined;
    return { message, stack };
  }
  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const rawMsg =
      typeof obj.message === 'string'
        ? obj.message
        : typeof obj.reason === 'string'
          ? obj.reason
          : '';
    const rawStack = typeof obj.stack === 'string' ? obj.stack : undefined;
    if (rawMsg) {
      return {
        message: sanitizeDiagnosticText(rawMsg),
        stack: rawStack ? sanitizeDiagnosticText(rawStack) : undefined,
      };
    }
    try {
      return { message: sanitizeDiagnosticText(JSON.stringify(obj)) };
    } catch {
      return { message: fallback };
    }
  }
  return { message: sanitizeDiagnosticText(String(err) || fallback) };
}

/** Meringkas elemen target klik UI untuk breadcrumb tanpa mengambil nilai input sensitif. */
export function describeUiEventTarget(target: EventTarget | null): string | null {
  if (!target || typeof target !== 'object') return null;
  const el = target as {
    tagName?: string;
    className?: unknown;
    closest?: (sel: string) => unknown;
    getAttribute?: (name: string) => string | null;
    textContent?: string | null;
  };
  const interactive =
    typeof el.closest === 'function'
      ? (el.closest('button, a, [role="button"], [role="tab"], select, input[type="checkbox"]') as typeof el | null)
      : null;
  const node = interactive || el;
  if (!node || !node.tagName) return null;

  const tag = node.tagName.toLowerCase();
  if (tag === 'input' && node.getAttribute?.('type') !== 'checkbox') {
    const aria = node.getAttribute?.('aria-label');
    return aria ? `input[${aria.slice(0, 32)}]` : 'input';
  }
  const cls =
    typeof node.className === 'string'
      ? node.className
          .trim()
          .split(/\s+/)
          .filter((c) => c && !c.startsWith('svelte-'))
          .slice(0, 2)
          .join('.')
      : '';
  const aria = node.getAttribute?.('aria-label')?.trim();
  const text = !aria ? node.textContent?.trim().replace(/\s+/g, ' ').slice(0, 28) : '';
  const suffix = aria ? ` (${aria.slice(0, 32)})` : text ? ` "${text}"` : '';
  return `${tag}${cls ? `.${cls}` : ''}${suffix}`;
}

async function defaultInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export class DiagnosticLogService {
  private entries: DiagnosticLogEntry[] = [];
  private breadcrumbs: string[] = [];
  private pendingFlush: DiagnosticLogEntry[] = [];
  private listeners = new Set<(snap: DiagnosticLogSnapshot) => void>();
  private contextProvider: (() => DiagnosticContext) | null = null;
  private deps: Required<DiagnosticLogDeps>;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isLogging = false;
  private seq = 0;
  private lastEntryMs = 0;
  private listenersTeardown: (() => void) | null = null;

  constructor(deps: DiagnosticLogDeps = {}) {
    this.deps = {
      isTauriFn: deps.isTauriFn ?? isTauriEnvironment,
      invokeFn: deps.invokeFn ?? defaultInvoke,
      nowFn: deps.nowFn ?? (() => Date.now()),
      appVersion: deps.appVersion ?? APP_VERSION,
    };
  }

  public setAppVersion(version: string) {
    if (version && version.trim()) {
      this.deps.appVersion = version.trim();
    }
  }

  public setContextProvider(provider: () => DiagnosticContext) {
    this.contextProvider = provider;
  }

  private getEffectiveContext(extra?: DiagnosticContext): DiagnosticContext | undefined {
    const base: DiagnosticContext = {
      appVersion: this.deps.appVersion,
      ...(this.contextProvider ? this.contextProvider() : {}),
      ...(extra ?? {}),
    };
    return sanitizeDiagnosticContext(base);
  }

  public recordBreadcrumb(action: string, detail?: string) {
    const ms = this.deps.nowFn();
    const cleanAction = sanitizeDiagnosticText(action.trim());
    if (!cleanAction) return;
    const cleanDetail = detail ? sanitizeDiagnosticText(detail.trim()) : '';
    const line = `${formatClockTime(ms)} ${cleanAction}${cleanDetail ? `: ${cleanDetail}` : ''}`;
    this.breadcrumbs.push(line);
    if (this.breadcrumbs.length > MAX_BREADCRUMBS) {
      this.breadcrumbs.splice(0, this.breadcrumbs.length - MAX_BREADCRUMBS);
    }
  }

  public getSnapshot(): DiagnosticLogSnapshot {
    let errorCount = 0;
    let warnCount = 0;
    for (const e of this.entries) {
      if (e.level === 'error') errorCount += e.count ?? 1;
      else if (e.level === 'warn') warnCount += e.count ?? 1;
    }
    return {
      entries: [...this.entries],
      errorCount,
      warnCount,
      breadcrumbCount: this.breadcrumbs.length,
    };
  }

  public subscribe(listener: (snap: DiagnosticLogSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // Jangan biarkan error subscriber memicu loop logging baru
      }
    }
  }

  public log(input: {
    message: string;
    level?: DiagnosticLogLevel;
    source?: DiagnosticLogSource;
    stack?: string;
    context?: DiagnosticContext;
    timestamp?: string;
    attachBreadcrumbs?: boolean;
    persist?: boolean;
  }): DiagnosticLogEntry {
    const parsedTsMs =
      input.timestamp && Number.isFinite(Date.parse(input.timestamp))
        ? Date.parse(input.timestamp)
        : null;
    const ms = parsedTsMs ?? this.deps.nowFn();
    const isoTimestamp = parsedTsMs !== null && input.timestamp ? input.timestamp : new Date(ms).toISOString();
    const level: DiagnosticLogLevel = input.level ?? 'info';
    const source: DiagnosticLogSource = input.source ?? 'app';
    const message = sanitizeDiagnosticText(String(input.message || '').trim() || '(empty log)');
    const stack = input.stack ? sanitizeDiagnosticText(input.stack) : undefined;

    if (this.isLogging) {
      return {
        id: `reentrant-${ms}`,
        time: formatClockTime(ms),
        timestamp: isoTimestamp,
        level,
        source,
        message,
      };
    }

    this.isLogging = true;
    try {
      const shouldPersist = input.persist ?? (level === 'error' || level === 'warn' || source === 'broker' || source === 'persistence');
      const last = this.entries[this.entries.length - 1];
      if (
        last &&
        last.level === level &&
        last.source === source &&
        last.message === message &&
        ms - this.lastEntryMs <= DEDUPE_WINDOW_MS
      ) {
        const updated: DiagnosticLogEntry = {
          ...last,
          time: formatClockTime(ms),
          timestamp: isoTimestamp,
          count: (last.count ?? 1) + 1,
        };
        this.entries[this.entries.length - 1] = updated;
        this.lastEntryMs = ms;
        if (shouldPersist && this.deps.isTauriFn()) {
          const pendingIdx = this.pendingFlush.findIndex((p) => p.id === updated.id);
          if (pendingIdx >= 0) {
            this.pendingFlush[pendingIdx] = updated;
          } else {
            this.pendingFlush.push(updated);
          }
          this.scheduleFlush(level === 'error' ? 0 : FLUSH_DEBOUNCE_MS);
        }
        this.notify();
        return updated;
      }

      const shouldAttachCrumbs = input.attachBreadcrumbs ?? level === 'error';
      const entry: DiagnosticLogEntry = {
        id: `${ms}-${++this.seq}`,
        time: formatClockTime(ms),
        timestamp: isoTimestamp,
        level,
        source,
        message,
        stack,
        context:
          level === 'error' || level === 'warn' || input.context
            ? this.getEffectiveContext(input.context)
            : undefined,
        breadcrumbs:
          shouldAttachCrumbs && this.breadcrumbs.length > 0
            ? this.breadcrumbs.slice(-ERROR_BREADCRUMB_SNAPSHOT)
            : undefined,
      };

      this.entries.push(entry);
      if (this.entries.length > MAX_ENTRIES) {
        this.entries.splice(0, this.entries.length - MAX_ENTRIES);
      }
      this.lastEntryMs = ms;

      if (shouldPersist && this.deps.isTauriFn()) {
        this.pendingFlush.push(entry);
        if (level === 'error') {
          this.scheduleFlush(0);
        } else {
          this.scheduleFlush(FLUSH_DEBOUNCE_MS);
        }
      }

      this.notify();
      return entry;
    } finally {
      this.isLogging = false;
    }
  }

  public logError(
    err: unknown,
    source: DiagnosticLogSource = 'runtime',
    prefix?: string
  ): DiagnosticLogEntry {
    const parsed = formatDiagnosticError(err);
    const fullMessage = prefix ? `${prefix}: ${parsed.message}` : parsed.message;
    return this.log({
      level: 'error',
      source,
      message: fullMessage,
      stack: parsed.stack,
      attachBreadcrumbs: true,
      persist: true,
    });
  }

  private scheduleFlush(delayMs: number) {
    if (this.flushTimer !== null) {
      if (delayMs === 0) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      } else {
        return;
      }
    }
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushToBackend();
    }, delayMs);
  }

  public async flushToBackend(): Promise<number> {
    if (!this.deps.isTauriFn() || this.pendingFlush.length === 0) {
      return 0;
    }
    const batch = this.pendingFlush.splice(0, this.pendingFlush.length);
    const payload = batch.map((e) => ({
      timestamp: e.timestamp,
      level: e.level,
      source: e.source,
      message: e.count && e.count > 1 ? `${e.message} (x${e.count})` : e.message,
      stack: e.stack ?? null,
      context: e.context ?? null,
      breadcrumbs: e.breadcrumbs ?? null,
    }));
    try {
      return await this.deps.invokeFn<number>('append_diagnostic_logs', { entries: payload });
    } catch {
      // Abaikan kegagalan tulis log agar tidak memicu cascading error
      return 0;
    }
  }

  /** Menyerap error yang terjadi saat early-boot sebelum Svelte terpasang. */
  public ingestEarlyBootLogs(): number {
    if (typeof window === 'undefined') return 0;
    const win = window as unknown as { __trawanganEarlyLogs?: EarlyBootLogRecord[] };
    const early = win.__trawanganEarlyLogs;
    if (!Array.isArray(early) || early.length === 0) return 0;

    const items = early.splice(0, early.length);
    let ingested = 0;
    for (const item of items) {
      const level: DiagnosticLogLevel =
        item.level === 'warn' || item.level === 'info' || item.level === 'success'
          ? item.level
          : 'error';
      const source: DiagnosticLogSource =
        item.source === 'promise' || item.source === 'console' ? item.source : 'runtime';
      this.log({
        level,
        source,
        message: item.message || 'Early-boot runtime error',
        stack: item.stack,
        timestamp: item.timestamp,
        attachBreadcrumbs: level === 'error',
        persist: true,
      });
      ingested += 1;
    }
    return ingested;
  }

  /** Memasang listener global browser (`error`, `unhandledrejection`, `console`, & UI breadcrumbs). */
  public installGlobalListeners(): () => void {
    if (this.listenersTeardown) {
      return this.listenersTeardown;
    }
    if (typeof window === 'undefined') {
      return () => {};
    }

    this.ingestEarlyBootLogs();
    (window as unknown as { __trawanganDiagnosticReady?: boolean }).__trawanganDiagnosticReady = true;

    const onWindowError = (event: ErrorEvent) => {
      const parsed = formatDiagnosticError(
        event.error ?? event.message,
        event.message || 'Uncaught window error'
      );
      const location =
        !parsed.stack && event.filename
          ? `${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0}`
          : undefined;
      this.log({
        level: 'error',
        source: 'runtime',
        message: parsed.message,
        stack: parsed.stack ?? location,
        attachBreadcrumbs: true,
        persist: true,
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const parsed = formatDiagnosticError(event.reason, 'Unhandled promise rejection');
      this.log({
        level: 'error',
        source: 'promise',
        message: parsed.message,
        stack: parsed.stack,
        attachBreadcrumbs: true,
        persist: true,
      });
    };

    const onUiClickCapture = (event: MouseEvent) => {
      const desc = describeUiEventTarget(event.target);
      if (desc) {
        this.recordBreadcrumb('ui.click', desc);
      }
    };

    const onBeforeUnload = () => {
      void this.flushToBackend();
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    window.addEventListener('click', onUiClickCapture, true);
    window.addEventListener('beforeunload', onBeforeUnload);

    const origConsoleError = console.error;
    const origConsoleWarn = console.warn;

    const formatConsoleArgs = (args: unknown[]): { message: string; stack?: string } => {
      const parts: string[] = [];
      let stack: string | undefined;
      for (const arg of args) {
        if (arg instanceof Error) {
          const parsed = formatDiagnosticError(arg);
          parts.push(parsed.message);
          if (!stack && parsed.stack) stack = parsed.stack;
        } else if (typeof arg === 'string') {
          parts.push(arg);
        } else {
          try {
            parts.push(JSON.stringify(arg));
          } catch {
            parts.push(String(arg));
          }
        }
      }
      return { message: parts.join(' '), stack };
    };

    console.error = (...args: unknown[]) => {
      origConsoleError.apply(console, args);
      if (this.isLogging) return;
      // Hindari duplikasi ketika error juga ditangkap oleh window.onerror / unhandledrejection
      const first = typeof args[0] === 'string' ? args[0] : '';
      if (
        first.startsWith('[TRAWANGAN_STARTUP_ERROR]') ||
        first.startsWith('[TRAWANGAN_UNHANDLED_REJECTION]')
      ) {
        return;
      }
      const formatted = formatConsoleArgs(args);
      this.log({
        level: 'error',
        source: 'console',
        message: formatted.message,
        stack: formatted.stack,
        attachBreadcrumbs: true,
        persist: true,
      });
    };

    console.warn = (...args: unknown[]) => {
      origConsoleWarn.apply(console, args);
      if (this.isLogging) return;
      const formatted = formatConsoleArgs(args);
      this.log({
        level: 'warn',
        source: 'console',
        message: formatted.message,
        stack: formatted.stack,
        attachBreadcrumbs: false,
        persist: true,
      });
    };

    const teardown = () => {
      (window as unknown as { __trawanganDiagnosticReady?: boolean }).__trawanganDiagnosticReady = false;
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
      window.removeEventListener('click', onUiClickCapture, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
      console.error = origConsoleError;
      console.warn = origConsoleWarn;
      if (this.flushTimer !== null) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      this.listenersTeardown = null;
    };

    this.listenersTeardown = teardown;
    return teardown;
  }

  public async readRecentDiskLogs(limit = 120): Promise<string[]> {
    if (!this.deps.isTauriFn()) return [];
    try {
      return await this.deps.invokeFn<string[]>('read_recent_diagnostic_logs', { limit });
    } catch {
      return [];
    }
  }

  public async getLogDirectory(): Promise<string | null> {
    if (!this.deps.isTauriFn()) return null;
    try {
      return await this.deps.invokeFn<string>('get_diagnostic_log_directory');
    } catch {
      return null;
    }
  }

  public async openLogFolder(): Promise<boolean> {
    if (!this.deps.isTauriFn()) return false;
    try {
      await this.flushToBackend();
      await this.deps.invokeFn('open_diagnostic_log_folder');
      return true;
    } catch {
      return false;
    }
  }

  public async clearAll(includeDisk = false): Promise<void> {
    this.entries = [];
    this.pendingFlush = [];
    if (includeDisk && this.deps.isTauriFn()) {
      try {
        await this.deps.invokeFn('clear_diagnostic_logs');
      } catch {
        // Abaikan kegagalan hapus berkas
      }
    }
    this.notify();
  }

  /** Menyusun paket teks diagnostik siap salin untuk pelaporan bug. */
  public buildDiagnosticBundle(limit = 40): string {
    const ctx = this.getEffectiveContext();
    const lines: string[] = [
      '=== trawangan diagnostic bundle ===',
      `Generated: ${new Date().toISOString()}`,
      `App Version: ${ctx?.appVersion ?? this.deps.appVersion}`,
      `Environment: ${this.deps.isTauriFn() ? 'Tauri Desktop' : 'Web Browser'}`,
    ];
    if (typeof navigator !== 'undefined' && navigator.userAgent) {
      lines.push(`User-Agent: ${navigator.userAgent}`);
    }
    if (ctx) {
      lines.push(`Context: ${JSON.stringify(ctx)}`);
    }

    const errors = this.entries.filter((e) => e.level === 'error').slice(-5);
    if (errors.length > 0) {
      lines.push('', '--- RECENT ERRORS ---');
      for (const err of errors) {
        lines.push(`[${err.timestamp}] [${err.source}] ${err.message}${err.count && err.count > 1 ? ` (x${err.count})` : ''}`);
        if (err.breadcrumbs && err.breadcrumbs.length > 0) {
          lines.push('  Breadcrumbs:');
          for (const b of err.breadcrumbs) lines.push(`    - ${b}`);
        }
        if (err.stack) {
          lines.push('  Stack:');
          for (const sLine of err.stack.split('\n')) lines.push(`    ${sLine}`);
        }
      }
    }

    if (this.breadcrumbs.length > 0) {
      lines.push('', '--- LAST BREADCRUMBS ---');
      for (const b of this.breadcrumbs.slice(-ERROR_BREADCRUMB_SNAPSHOT)) {
        lines.push(`  - ${b}`);
      }
    }

    const tail = this.entries.slice(-limit);
    lines.push('', `--- LAST ${tail.length} LOG EVENTS ---`);
    for (const item of tail) {
      lines.push(
        `[${item.time}] [${item.level.toUpperCase()}] [${item.source}] ${item.message}${item.count && item.count > 1 ? ` (x${item.count})` : ''}`
      );
    }

    return lines.join('\n');
  }
}

export const diagnosticLogger = new DiagnosticLogService();
