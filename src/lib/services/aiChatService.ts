/**
 * Layanan klien **`Rembug`** (In-App AI Chat & Custom LLM Hub).
 *
 * Membungkus seluruh Tauri IPC commands `ai_*` dan aliran streaming `Channel<AiStreamEvent>`
 * dari Rust Core tanpa menyimpan API key di konteks JavaScript.
 */

import { Channel, invoke } from '@tauri-apps/api/core';
import { storage } from './persistence';

const MAX_THUMBNAIL_BYTES = 25 * 1024;

/** Membaca default global `Rembug Mutation Policy` dari SQLite `app_preferences` (`ADR-0026`). */
export function getDefaultRembugMutationMode(): 'read_only' | 'ask' {
  const saved = storage.getUiPreferenceSync<string>('rembug_default_mutation_mode');
  return saved === 'read_only' ? 'read_only' : 'ask';
}

/** Menyimpan default global `Rembug Mutation Policy` ke SQLite `app_preferences` (`ADR-0026`). */
export async function setDefaultRembugMutationMode(mode: 'read_only' | 'ask'): Promise<void> {
  await storage.setUiPreference('rembug_default_mutation_mode', mode);
}

export type AiProtocol = 'openai_compat' | 'anthropic' | 'gemini';
export type AiToolsetProfile = 'no_tools' | 'core_read_only' | 'full_read_only' | 'full_with_mutations';
export type EndpointSecurity = 'loopback' | 'private_lan' | 'public_https' | 'public_insecure_http';

export interface ProviderPreset {
  id: string;
  label: string;
  protocol: AiProtocol;
  baseUrl: string;
  defaultModel: string;
  defaultToolset: AiToolsetProfile;
  defaultContextWindow: number;
  requiresApiKey: boolean;
  isLocal: boolean;
}

export interface EndpointCheckResult {
  security: EndpointSecurity;
  isLocal: boolean;
  requiresInsecureAck: boolean;
}

export interface AiProfilePublic {
  id: string;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyHint: string;
  allowInsecureHttp: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  toolsetProfile: AiToolsetProfile;
  temperature: number | null;
  maxTokens: number | null;
  contextWindow: number | null;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AiProfileUpsertInput {
  id?: string | null;
  name: string;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  /** `null`/undefined: pertahankan key lama; `""`: hapus key; teks non-kosong: ganti key. */
  apiKey?: string | null;
  allowInsecureHttp: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
  toolsetProfile: AiToolsetProfile;
  temperature?: number | null;
  maxTokens?: number | null;
  contextWindow?: number | null;
  isDefault: boolean;
}

export interface RembugPersonaView {
  id: string;
  name: string;
  scriptGlyph: string | null;
  description: string;
  systemPrompt: string;
  isBuiltin: boolean;
  forkedFrom: string | null;
}

export interface AiCustomPersonaInput {
  id?: string | null;
  name: string;
  description: string;
  systemPrompt: string;
  forkedFrom?: string | null;
}

export interface AiThread {
  id: string;
  title: string;
  profileId: string | null;
  personaId: string;
  mutationMode: 'read_only' | 'ask' | 'autonomous';
  symbolHint: string | null;
  timeframeHint: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface AiThreadSearchHit {
  thread: AiThread;
  matchSnippet: string;
  matchedIn: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number | null;
  isEstimated?: boolean;
}

export interface ToolsetTokenEstimate {
  toolCount: number;
  estimatedTokens: number;
  isCompact: boolean;
}

export interface AiMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  reasoningContent: string | null;
  attachmentsJson: string | null;
  toolCallsJson: string | null;
  toolResultsJson: string | null;
  usageJson: string | null;
  createdAt: number;
}

export interface ActiveToolCallItem {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  status: 'running' | 'ok' | 'error';
  durationMs?: number;
  summary?: string;
}

export interface RembugSlashCommandView {
  id: string;
  slug: string;
  name: string;
  description: string;
  template: string;
  isBuiltin: boolean;
  forkedFrom: string | null;
  autoAttachSnapshot: boolean;
  prefersMutations: boolean;
}

export interface AiCustomCommandInput {
  id?: string | null;
  slug: string;
  name: string;
  description: string;
  template: string;
  forkedFrom?: string | null;
}

export interface MutationActionPreview {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface PendingMutationBatch {
  batchId: string;
  actions: MutationActionPreview[];
}

export interface ImageAttachmentInput {
  mimeType: string;
  dataBase64: string;
  thumbFile?: string | null;
  label?: string | null;
  previewDataUrl?: string;
}

export type AiStreamEvent =
  | { type: 'text_delta'; delta: string }
  | { type: 'reasoning_delta'; delta: string }
  | { type: 'tool_call_start'; id: string; name: string; arguments: Record<string, unknown> }
  | { type: 'tool_call_result'; id: string; name: string; ok: boolean; duration_ms: number; summary: string }
  | { type: 'mutation_approval_required'; batch_id: string; actions: MutationActionPreview[] }
  | { type: 'mutation_batch_resolved'; batch_id: string; approved_count: number; rejected_count: number; escalated_autonomous: boolean }
  | { type: 'usage'; prompt_tokens: number; completion_tokens: number; cached_tokens: number | null }
  | { type: 'context_compacted'; dropped_messages: number; compacted_tool_outputs: number; estimated_tokens: number; context_window: number }
  | { type: 'done'; message_id: string; finish_reason: string | null }
  | { type: 'error'; message: string }
  | { type: 'cancelled' };

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getProviderPresets(): Promise<ProviderPreset[]> {
  if (!isTauriRuntime()) return [];
  return invoke<ProviderPreset[]>('ai_get_presets');
}

export async function classifyEndpoint(baseUrl: string): Promise<EndpointCheckResult> {
  if (!isTauriRuntime()) {
    return { security: 'public_https', isLocal: false, requiresInsecureAck: false };
  }
  return invoke<EndpointCheckResult>('ai_classify_endpoint', { baseUrl });
}

export async function listAiProfiles(): Promise<AiProfilePublic[]> {
  if (!isTauriRuntime()) return [];
  return invoke<AiProfilePublic[]>('ai_list_profiles');
}

export async function saveAiProfile(input: AiProfileUpsertInput): Promise<AiProfilePublic> {
  return invoke<AiProfilePublic>('ai_save_profile', { input });
}

export async function deleteAiProfile(id: string): Promise<boolean> {
  return invoke<boolean>('ai_delete_profile', { id });
}

export async function testAiProfile(input: {
  profileId?: string | null;
  protocol: AiProtocol;
  baseUrl: string;
  model: string;
  apiKey?: string | null;
  allowInsecureHttp: boolean;
}): Promise<string> {
  return invoke<string>('ai_test_profile', { input });
}

export async function fetchAiModels(input: {
  profileId?: string | null;
  protocol: AiProtocol;
  baseUrl: string;
  apiKey?: string | null;
  allowInsecureHttp?: boolean;
}): Promise<string[]> {
  return invoke<string[]>('ai_fetch_models', { input });
}

export async function listAiPersonas(lang: string): Promise<RembugPersonaView[]> {
  if (!isTauriRuntime()) return [];
  return invoke<RembugPersonaView[]>('ai_list_personas', { lang });
}

export async function saveAiPersona(input: AiCustomPersonaInput): Promise<unknown> {
  return invoke('ai_save_persona', { input });
}

export async function deleteAiPersona(id: string): Promise<boolean> {
  return invoke<boolean>('ai_delete_persona', { id });
}

export async function listAiCommands(lang: string): Promise<RembugSlashCommandView[]> {
  if (!isTauriRuntime()) return [];
  return invoke<RembugSlashCommandView[]>('ai_list_commands', { lang });
}

export async function saveAiCommand(input: AiCustomCommandInput): Promise<unknown> {
  return invoke('ai_save_command', { input });
}

export async function deleteAiCommand(id: string): Promise<boolean> {
  return invoke<boolean>('ai_delete_command', { id });
}

export async function resolveMutationBatch(
  batchId: string,
  decision: {
    approvedIds: string[];
    approveThreadAutonomous: boolean;
    rejectedAll: boolean;
  }
): Promise<boolean> {
  return invoke<boolean>('ai_resolve_mutation_batch', { batchId, decision });
}

export async function captureCleanChartSnapshot(): Promise<{
  mimeType: string;
  dataBase64: string;
  meta: Record<string, unknown>;
}> {
  return invoke('ai_capture_clean_snapshot');
}

export async function saveRembugThumbnail(
  threadId: string,
  thumbId: string,
  dataBase64: string
): Promise<string> {
  return invoke<string>('ai_save_thumbnail', { threadId, thumbId, dataBase64 });
}

export async function readRembugThumbnail(
  threadId: string,
  fileName: string
): Promise<string> {
  return invoke<string>('ai_read_thumbnail', { threadId, fileName });
}

/** Membuat thumbnail JPEG kecil (lebar maks. 240px, < 25 KB) via HTMLCanvasElement. */
export async function createThumbnailDataUrl(
  sourceDataUrl: string,
  maxWidth = 240,
  quality = 0.72
): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, w, h);

      // Turunkan kualitas JPEG bertahap hingga ukuran payload biner < 25 KB (ADR-0035 Fase 2)
      let q = quality;
      let out = canvas.toDataURL('image/jpeg', q);
      const estimateBytes = (dataUrl: string) => {
        const b64 = dataUrl.split(',')[1] || '';
        return Math.floor((b64.length * 3) / 4);
      };
      while (estimateBytes(out) >= MAX_THUMBNAIL_BYTES && q > 0.25) {
        q = Math.max(0.25, q - 0.12);
        out = canvas.toDataURL('image/jpeg', q);
      }
      resolve(estimateBytes(out) < MAX_THUMBNAIL_BYTES ? out : null);
    };
    img.onerror = () => resolve(null);
    img.src = sourceDataUrl;
  });
}

export async function listAiThreads(symbolFilter?: string | null): Promise<AiThread[]> {
  if (!isTauriRuntime()) return [];
  return invoke<AiThread[]>('ai_list_threads', { symbolFilter: symbolFilter || null });
}

export async function searchAiThreads(
  query: string,
  symbolFilter?: string | null
): Promise<AiThreadSearchHit[]> {
  if (!isTauriRuntime()) return [];
  return invoke<AiThreadSearchHit[]>('ai_search_threads', {
    query,
    symbolFilter: symbolFilter || null,
  });
}

export async function renderThreadMarkdown(threadId: string, lang: string): Promise<string> {
  return invoke<string>('ai_render_thread_markdown', { threadId, lang });
}

export async function exportThreadMarkdown(threadId: string, lang: string): Promise<string | null> {
  return invoke<string | null>('ai_export_thread_markdown', { threadId, lang });
}

export async function estimateToolsetTokens(input: {
  toolsetProfile: AiToolsetProfile;
  mutationMode: 'read_only' | 'ask' | 'autonomous';
  contextWindow: number;
  supportsTools: boolean;
}): Promise<ToolsetTokenEstimate> {
  if (!isTauriRuntime()) {
    return { toolCount: 0, estimatedTokens: 0, isCompact: input.contextWindow <= 16384 };
  }
  return invoke<ToolsetTokenEstimate>('ai_estimate_toolset_tokens', input);
}

export async function createAiThread(input: {
  title?: string;
  profileId?: string | null;
  personaId?: string | null;
  mutationMode?: 'read_only' | 'ask' | 'autonomous';
  symbolHint?: string | null;
  timeframeHint?: string | null;
}): Promise<AiThread> {
  return invoke<AiThread>('ai_create_thread', { input });
}

export async function updateAiThread(input: {
  id: string;
  title?: string;
  profileId?: string | null;
  clearProfile?: boolean;
  personaId?: string;
  mutationMode?: 'read_only' | 'ask' | 'autonomous';
  symbolHint?: string;
  timeframeHint?: string;
}): Promise<AiThread | null> {
  return invoke<AiThread | null>('ai_update_thread', { input });
}

export async function deleteAiThread(id: string): Promise<boolean> {
  return invoke<boolean>('ai_delete_thread', { id });
}

export async function getAiMessages(threadId: string): Promise<AiMessage[]> {
  if (!isTauriRuntime()) return [];
  return invoke<AiMessage[]>('ai_get_messages', { threadId });
}

export async function cancelAiStream(threadId: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>('ai_cancel_stream', { threadId });
}

export async function sendAiMessageStream(
  input: {
    threadId: string;
    content: string;
    lang: string;
    profileId?: string | null;
    personaId?: string | null;
    mutationMode?: 'read_only' | 'ask' | 'autonomous';
    includeAutoContext: boolean;
    autoContextText?: string | null;
    symbolHint?: string | null;
    timeframeHint?: string | null;
    attachments?: Array<{
      mimeType: string;
      dataBase64: string;
      thumbFile?: string | null;
      label?: string | null;
    }>;
  },
  onEvent: (event: AiStreamEvent) => void
): Promise<void> {
  const channel = new Channel<AiStreamEvent>();
  channel.onmessage = onEvent;
  await invoke('ai_send_message', { input, onEvent: channel });
}

export async function regenerateLastResponseStream(
  input: {
    threadId: string;
    profileId?: string | null;
    personaId?: string | null;
    mutationMode?: 'read_only' | 'ask' | 'autonomous';
    lang: string;
    includeAutoContext: boolean;
    autoContextText?: string | null;
  },
  onEvent: (event: AiStreamEvent) => void
): Promise<void> {
  const channel = new Channel<AiStreamEvent>();
  channel.onmessage = onEvent;
  await invoke('ai_regenerate_last_response', { input, onEvent: channel });
}

/** Format ringkas angka token (mis. `1420` -> `1.4K`, `200000` -> `200K`). */
export function formatTokenCount(count: number): string {
  const n = Math.max(0, Math.round(count));
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m % 1 === 0 ? m.toFixed(0) : m.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    const k = n / 1_000;
    return `${k >= 10 || k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}K`;
  }
  return String(n);
}

/** Hitung persentase *cache hit* dari token prompt yang di-cache. */
export function computeCacheHitPercent(promptTokens: number, cachedTokens: number | null | undefined): number {
  if (!cachedTokens || cachedTokens <= 0 || promptTokens <= 0) return 0;
  return Math.min(100, Math.round((cachedTokens / promptTokens) * 100));
}

/** Mengurai `usageJson` tersimpan di SQLite menjadi objek `TokenUsage` aman. */
export function parseStoredUsage(usageJson: string | null | undefined): TokenUsage | null {
  if (!usageJson) return null;
  try {
    const obj = JSON.parse(usageJson) as {
      promptTokens?: number;
      completionTokens?: number;
      cachedTokens?: number | null;
    };
    const promptTokens = Number(obj.promptTokens ?? 0);
    const completionTokens = Number(obj.completionTokens ?? 0);
    if (promptTokens <= 0 && completionTokens <= 0) return null;
    const cachedRaw = obj.cachedTokens;
    const cachedTokens = typeof cachedRaw === 'number' && cachedRaw > 0 ? cachedRaw : null;
    return { promptTokens, completionTokens, cachedTokens, isEstimated: false };
  } catch {
    return null;
  }
}

/** Mengestimasi token teks ringan di sisi klien (`ceil(chars / 4)`), tanpa library tokenizer. */
export function estimateTextTokensClient(text: string): number {
  const len = (text || '').length;
  return len === 0 ? 0 : Math.ceil(len / 4);
}

/** Mengestimasi total token konteks saat ini + draf composer & lampiran aktif. */
export function estimateDraftTokens(params: {
  messages: Array<{ content: string; reasoningContent?: string | null; toolCallsJson?: string | null; toolResultsJson?: string | null }>;
  draftText?: string;
  attachmentsCount?: number;
  toolSchemaTokens?: number;
}): number {
  let total = Math.max(0, Math.round(params.toolSchemaTokens ?? 0));
  for (const m of params.messages) {
    total += 4;
    total += estimateTextTokensClient(m.content || '');
    if (m.reasoningContent) total += estimateTextTokensClient(m.reasoningContent);
    if (m.toolCallsJson) total += estimateTextTokensClient(m.toolCallsJson);
    if (m.toolResultsJson) total += estimateTextTokensClient(m.toolResultsJson);
  }
  if (params.draftText) {
    total += estimateTextTokensClient(params.draftText);
  }
  if (params.attachmentsCount && params.attachmentsCount > 0) {
    total += params.attachmentsCount * 768;
  }
  return total;
}

/** Mengakumulasi total token & cache hit di seluruh pesan thread. */
export function aggregateThreadUsage(messages: Array<{ role: string; content: string; usageJson?: string | null }>): {
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
  cacheHitPercent: number;
  hasProviderUsage: boolean;
} {
  let promptTokens = 0;
  let completionTokens = 0;
  let cachedTokens = 0;
  let hasProviderUsage = false;

  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    const u = parseStoredUsage(m.usageJson);
    if (u) {
      hasProviderUsage = true;
      promptTokens += u.promptTokens;
      completionTokens += u.completionTokens;
      cachedTokens += u.cachedTokens ?? 0;
    }
  }

  return {
    promptTokens,
    completionTokens,
    cachedTokens,
    cacheHitPercent: computeCacheHitPercent(promptTokens, cachedTokens),
    hasProviderUsage,
  };
}

/** Resolusi kapasitas `context_window` efektif di UI sesuai default preset. */
export function resolveProfileContextWindow(profile: AiProfilePublic | null): number {
  if (!profile) return 16384;
  if (profile.contextWindow && profile.contextWindow >= 512) return profile.contextWindow;
  const url = (profile.baseUrl || '').toLowerCase();
  if (
    url.includes('127.0.0.1') ||
    url.includes('localhost') ||
    url.includes('::1') ||
    url.includes('192.168.') ||
    url.includes('10.')
  ) {
    return 16384;
  }
  if (profile.protocol === 'anthropic') return 200000;
  if (profile.protocol === 'gemini') return 1000000;
  if (url.includes('groq.com')) return 32768;
  return 128000;
}

/** Membantu membangun string konteks ringkas untuk `ContextPill` dan fallback injeksi konteks. */
export function buildChartContextSummary(params: {
  providerId?: string;
  symbol?: string;
  timeframe?: string;
  lastPrice?: number | null;
  indicatorsCount?: number;
  plansCount?: number;
}): string {
  const sym = params.symbol?.trim();
  if (!sym) return '';
  const prov = params.providerId?.trim() || 'unknown';
  const tf = params.timeframe?.trim() || '?';
  const parts = [`${prov}:${sym}`, tf];
  if (typeof params.lastPrice === 'number' && Number.isFinite(params.lastPrice)) {
    parts.push(`Price ${params.lastPrice}`);
  }
  if (typeof params.indicatorsCount === 'number' && params.indicatorsCount > 0) {
    parts.push(`${params.indicatorsCount} ind`);
  }
  if (typeof params.plansCount === 'number' && params.plansCount > 0) {
    parts.push(`${params.plansCount} plan`);
  }
  return parts.join(' | ');
}

/** Mengurai `toolCallsJson` & `toolResultsJson` dari SQLite menjadi item `ActiveToolCallItem`. */
export function parseStoredToolCalls(
  toolCallsJson: string | null,
  toolResultsJson: string | null
): ActiveToolCallItem[] {
  if (!toolCallsJson) return [];
  try {
    const calls = JSON.parse(toolCallsJson) as Array<{
      id: string;
      name: string;
      arguments?: Record<string, unknown>;
    }>;
    const resultsMap = new Map<string, { content: string; ok: boolean }>();
    if (toolResultsJson) {
      const results = JSON.parse(toolResultsJson) as Array<{
        toolCallId: string;
        content: string;
      }>;
      for (const r of results) {
        const isErr = typeof r.content === 'string' && r.content.startsWith('{"error":');
        resultsMap.set(r.toolCallId, { content: r.content, ok: !isErr });
      }
    }
    return calls.map((c) => {
      const res = resultsMap.get(c.id);
      return {
        id: c.id,
        name: c.name,
        arguments: c.arguments || {},
        status: res ? (res.ok ? 'ok' : 'error') : 'ok',
        summary: res ? `${res.content.length} byte` : undefined,
      };
    });
  } catch {
    return [];
  }
}
