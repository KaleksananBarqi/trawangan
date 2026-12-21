/**
 * Controller headless (bebas DOM/Svelte) untuk state machine percakapan **`Rembug`**.
 *
 * Menyatukan manajemen state streaming (`applyStreamEvent`), validasi lampiran gambar
 * (maks 3 file / 2 MB / total 4 MB), penyaringan & hint `/slash` command, perhitungan
 * rasio *context window*, serta orkestrasi `send`, `regenerateLast`, `stop`, dan
 * persetujuan batch `Ask Before Mutate` di balik port transport `RembugTransportPort`.
 */

import {
  aggregateThreadUsage,
  cancelAiStream,
  captureCleanChartSnapshot,
  createAiThread,
  createThumbnailDataUrl,
  deleteAiThread,
  estimateDraftTokens,
  estimateToolsetTokens,
  exportThreadMarkdown,
  getAiMessages,
  getDefaultRembugMutationMode,
  listAiCommands,
  listAiPersonas,
  listAiProfiles,
  listAiThreads,
  regenerateLastResponseStream,
  renderThreadMarkdown,
  resolveMutationBatch,
  resolveProfileContextWindow,
  saveRembugThumbnail,
  sendAiMessageStream,
  updateAiThread,
  type ActiveToolCallItem,
  type AiMessage,
  type AiProfilePublic,
  type AiStreamEvent,
  type AiThread,
  type ImageAttachmentInput,
  type PendingMutationBatch,
  type RembugPersonaView,
  type RembugSlashCommandView,
  type TokenUsage,
  type ToolsetTokenEstimate,
} from './aiChatService';

export const REMBUG_MAX_ATTACHMENTS = 3;
export const REMBUG_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const REMBUG_MAX_TOTAL_BYTES = 4 * 1024 * 1024;
export const REMBUG_ALLOWED_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export type RembugMutationMode = 'read_only' | 'ask' | 'autonomous';

export interface RembugTransportPort {
  listProfiles(): Promise<AiProfilePublic[]>;
  listPersonas(lang: string): Promise<RembugPersonaView[]>;
  listCommands(lang: string): Promise<RembugSlashCommandView[]>;
  listThreads(): Promise<AiThread[]>;
  getMessages(threadId: string): Promise<AiMessage[]>;
  createThread(input: {
    title: string;
    profileId: string | null;
    personaId: string;
    mutationMode: RembugMutationMode;
    symbolHint: string | null;
    timeframeHint: string | null;
  }): Promise<AiThread>;
  updateThread(input: {
    id: string;
    title?: string;
    profileId?: string;
    personaId?: string;
    mutationMode?: RembugMutationMode;
  }): Promise<AiThread | null>;
  deleteThread(id: string): Promise<unknown>;
  sendMessageStream(
    input: Parameters<typeof sendAiMessageStream>[0],
    onEvent: (ev: AiStreamEvent) => void
  ): Promise<void>;
  regenerateLastStream(
    input: Parameters<typeof regenerateLastResponseStream>[0],
    onEvent: (ev: AiStreamEvent) => void
  ): Promise<void>;
  cancelStream(threadId: string): Promise<unknown>;
  resolveMutationBatch(
    batchId: string,
    decision: {
      approvedIds: string[];
      approveThreadAutonomous: boolean;
      rejectedAll: boolean;
    }
  ): Promise<unknown>;
  captureCleanSnapshot(): Promise<{ mimeType: string; dataBase64: string }>;
  createThumbnailDataUrl(sourceUrl: string, maxWidth: number, quality: number): Promise<string | null>;
  saveThumbnail(threadId: string, name: string, dataUrl: string): Promise<string | null>;
  estimateToolsetTokens(input: {
    toolsetProfile: AiProfilePublic['toolsetProfile'];
    mutationMode: RembugMutationMode;
    contextWindow: number;
    supportsTools: boolean;
  }): Promise<ToolsetTokenEstimate>;
  renderThreadMarkdown(threadId: string, lang: string): Promise<string>;
  exportThreadMarkdown(threadId: string, lang: string): Promise<string | null>;
  getDefaultMutationMode(): 'read_only' | 'ask';
}

/** Adapter transport produksi yang membungkus `aiChatService.ts` (Tauri IPC). */
export function createDefaultRembugTransport(): RembugTransportPort {
  return {
    listProfiles: listAiProfiles,
    listPersonas: listAiPersonas,
    listCommands: listAiCommands,
    listThreads: listAiThreads,
    getMessages: getAiMessages,
    createThread: createAiThread,
    updateThread: updateAiThread,
    deleteThread: deleteAiThread,
    sendMessageStream: sendAiMessageStream,
    regenerateLastStream: regenerateLastResponseStream,
    cancelStream: cancelAiStream,
    resolveMutationBatch,
    captureCleanSnapshot: captureCleanChartSnapshot,
    createThumbnailDataUrl,
    saveThumbnail: saveRembugThumbnail,
    estimateToolsetTokens,
    renderThreadMarkdown,
    exportThreadMarkdown,
    getDefaultMutationMode: getDefaultRembugMutationMode,
  };
}

/** Memvalidasi kandidat lampiran gambar terhadap batas `ADR-0035` (MIME, 3 file, 2 MB/file, 4 MB total). */
export function validateRembugImageCandidate(
  candidate: { type: string; size: number },
  existingCount: number,
  existingTotalBytes = 0
): 'ok' | 'max_count' | 'invalid_mime' | 'max_file_size' | 'max_total_size' {
  if (existingCount >= REMBUG_MAX_ATTACHMENTS) return 'max_count';
  if (!REMBUG_ALLOWED_MIMES.includes(candidate.type as (typeof REMBUG_ALLOWED_MIMES)[number])) {
    return 'invalid_mime';
  }
  if (candidate.size > REMBUG_MAX_FILE_BYTES) return 'max_file_size';
  if (existingTotalBytes + candidate.size > REMBUG_MAX_TOTAL_BYTES) return 'max_total_size';
  return 'ok';
}

/** Mengekstrak query `/slash` saat user mengetik token perintah di awal composer. */
export function extractSlashQuery(draftInput: string): string | null {
  const trimmed = draftInput.trimStart();
  if (!trimmed.startsWith('/')) return null;
  if (/\s/.test(trimmed)) return null;
  return trimmed.slice(1).toLowerCase();
}

/** Menyaring daftar slash command sesuai query aktif di composer. */
export function filterRembugSlashCommands(
  draftInput: string,
  commands: RembugSlashCommandView[]
): RembugSlashCommandView[] {
  const query = extractSlashQuery(draftInput);
  if (query === null) return [];
  return commands.filter((c) => c.slug.toLowerCase().includes(query));
}

/** Mengecek apakah perintah `/slash` di composer meminta izin mutasi sementara mode masih `read_only`. */
export function shouldShowSlashMutationHint(
  draftInput: string,
  commands: RembugSlashCommandView[],
  mode: RembugMutationMode
): boolean {
  const trimmed = draftInput.trimStart();
  if (!trimmed.startsWith('/')) return false;
  const slug = trimmed.split(/\s+/)[0].slice(1).toLowerCase();
  const matched = commands.find((c) => c.slug.toLowerCase() === slug);
  return Boolean(matched?.prefersMutations && mode === 'read_only');
}

export interface RembugContextMetrics {
  activeContextWindow: number;
  threadUsageSummary: {
    promptTokens: number;
    completionTokens: number;
    cachedTokens: number;
    cacheHitPercent: number;
  };
  estimatedContextTokens: number;
  contextRatio: number;
  contextHighWarning: boolean;
}

/** Menghitung metrik pemakaian token & indikator peringatan ambang 80% jendela konteks. */
export function computeRembugContextMetrics(params: {
  profile: AiProfilePublic | null;
  messages: AiMessage[];
  draftText: string;
  attachmentsCount: number;
  toolSchemaTokens: number;
}): RembugContextMetrics {
  const activeContextWindow = resolveProfileContextWindow(params.profile);
  const threadUsageSummary = aggregateThreadUsage(params.messages);
  const estimatedContextTokens = estimateDraftTokens({
    messages: params.messages,
    draftText: params.draftText,
    attachmentsCount: params.attachmentsCount,
    toolSchemaTokens: params.toolSchemaTokens,
  });
  const contextRatio =
    activeContextWindow > 0 ? Math.min(1, estimatedContextTokens / activeContextWindow) : 0;
  return {
    activeContextWindow,
    threadUsageSummary,
    estimatedContextTokens,
    contextRatio,
    contextHighWarning: contextRatio >= 0.8,
  };
}

/** State reaktif terpusat milik satu sesi `Rembug`. */
export interface RembugSessionState {
  profiles: AiProfilePublic[];
  personas: RembugPersonaView[];
  slashCommands: RembugSlashCommandView[];
  threads: AiThread[];
  messages: AiMessage[];
  activeThreadId: string | null;
  selectedProfileId: string | null;
  selectedPersonaId: string;
  selectedMutationMode: RembugMutationMode;
  attachments: ImageAttachmentInput[];
  isStreaming: boolean;
  streamText: string;
  streamReasoning: string;
  streamTools: ActiveToolCallItem[];
  pendingBatch: PendingMutationBatch | null;
  streamError: string | null;
  lastFailedPrompt: string | null;
  compactedEventCount: number;
  lastUsage: TokenUsage | null;
}

export function createInitialRembugState(): RembugSessionState {
  return {
    profiles: [],
    personas: [],
    slashCommands: [],
    threads: [],
    messages: [],
    activeThreadId: null,
    selectedProfileId: null,
    selectedPersonaId: 'kresna',
    selectedMutationMode: 'ask',
    attachments: [],
    isStreaming: false,
    streamText: '',
    streamReasoning: '',
    streamTools: [],
    pendingBatch: null,
    streamError: null,
    lastFailedPrompt: null,
    compactedEventCount: 0,
    lastUsage: null,
  };
}

/** Menerapkan satu `AiStreamEvent` ke state secara deterministik dan bebas side-effect DOM. */
export function reduceRembugStreamEvent(
  state: RembugSessionState,
  ev: AiStreamEvent,
  retryPrompt?: string
): RembugSessionState {
  switch (ev.type) {
    case 'text_delta':
      return { ...state, streamText: state.streamText + ev.delta };
    case 'reasoning_delta':
      return { ...state, streamReasoning: state.streamReasoning + ev.delta };
    case 'tool_call_start':
      return {
        ...state,
        streamTools: [
          ...state.streamTools,
          { id: ev.id, name: ev.name, arguments: ev.arguments, status: 'running' },
        ],
      };
    case 'tool_call_result':
      return {
        ...state,
        streamTools: state.streamTools.map((tc) =>
          tc.id === ev.id
            ? {
                ...tc,
                status: ev.ok ? 'ok' : 'error',
                durationMs: ev.duration_ms,
                summary: ev.summary,
              }
            : tc
        ),
      };
    case 'mutation_approval_required':
      return {
        ...state,
        pendingBatch: { batchId: ev.batch_id, actions: ev.actions },
      };
    case 'mutation_batch_resolved':
      return {
        ...state,
        pendingBatch: null,
        selectedMutationMode: ev.escalated_autonomous
          ? 'autonomous'
          : state.selectedMutationMode,
      };
    case 'usage':
      return {
        ...state,
        lastUsage: {
          promptTokens: ev.prompt_tokens,
          completionTokens: ev.completion_tokens,
          cachedTokens: ev.cached_tokens,
        },
      };
    case 'context_compacted':
      return { ...state, compactedEventCount: state.compactedEventCount + 1 };
    case 'error':
      return {
        ...state,
        streamError: ev.message,
        lastFailedPrompt: retryPrompt ?? state.lastFailedPrompt,
      };
    default:
      return state;
  }
}

export interface SendMessageOptions {
  content: string;
  lang: string;
  includeAutoContext: boolean;
  contextSummary: string;
  activeSymbol: string;
  activeTimeframe: string;
  onAfterChunk?: () => void;
}

/** Estimasi ukuran byte payload base64 untuk penegakan kuota total 4 MB. */
export function estimateBase64Bytes(base64: string): number {
  const clean = base64.trim();
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/** Controller headless untuk satu instance panel `Rembug`. */
export class RembugSessionController {
  private state: RembugSessionState = createInitialRembugState();
  private listeners = new Set<(s: RembugSessionState) => void>();

  constructor(private readonly transport: RembugTransportPort = createDefaultRembugTransport()) {}

  getState(): RembugSessionState {
    return this.state;
  }

  subscribe(listener: (s: RembugSessionState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private setState(next: RembugSessionState): void {
    this.state = next;
    for (const fn of this.listeners) fn(next);
  }

  private patch(partial: Partial<RembugSessionState>): void {
    this.setState({ ...this.state, ...partial });
  }

  clearError(): void {
    this.patch({ streamError: null });
  }

  removeAttachment(index: number): void {
    this.patch({
      attachments: this.state.attachments.filter((_, i) => i !== index),
    });
  }

  /** Menambahkan lampiran gambar mentah setelah lolos validasi kuota & MIME. */
  addValidatedAttachment(item: ImageAttachmentInput): { ok: true } | { ok: false; reason: string } {
    const existingBytes = this.state.attachments.reduce(
      (sum, a) => sum + estimateBase64Bytes(a.dataBase64),
      0
    );
    const check = validateRembugImageCandidate(
      { type: item.mimeType, size: estimateBase64Bytes(item.dataBase64) },
      this.state.attachments.length,
      existingBytes
    );
    if (check !== 'ok') {
      return { ok: false, reason: check };
    }
    this.patch({ attachments: [...this.state.attachments, item], streamError: null });
    return { ok: true };
  }

  /** Mengambil snapshot chart bersih dan menambahkannya ke daftar lampiran aktif. */
  async attachChartSnapshot(label: string): Promise<'ok' | 'max_count' | 'error'> {
    if (this.state.attachments.length >= REMBUG_MAX_ATTACHMENTS) return 'max_count';
    try {
      const snap = await this.transport.captureCleanSnapshot();
      const previewDataUrl = `data:${snap.mimeType};base64,${snap.dataBase64}`;
      this.patch({
        attachments: [
          ...this.state.attachments,
          {
            mimeType: snap.mimeType,
            dataBase64: snap.dataBase64,
            label,
            previewDataUrl,
          },
        ],
        streamError: null,
      });
      return 'ok';
    } catch (err) {
      this.patch({ streamError: String(err) });
      return 'error';
    }
  }

  applyEvent(ev: AiStreamEvent, retryPrompt?: string): void {
    this.setState(reduceRembugStreamEvent(this.state, ev, retryPrompt));
  }

  async refreshCatalogs(lang: string): Promise<void> {
    try {
      const [profiles, personas, slashCommands, threads] = await Promise.all([
        this.transport.listProfiles(),
        this.transport.listPersonas(lang),
        this.transport.listCommands(lang),
        this.transport.listThreads(),
      ]);
      const defaultMode = this.transport.getDefaultMutationMode();
      let selectedProfileId = this.state.selectedProfileId;
      if (!selectedProfileId || !profiles.some((p) => p.id === selectedProfileId)) {
        const def = profiles.find((p) => p.isDefault) ?? profiles[0] ?? null;
        selectedProfileId = def?.id ?? null;
      }

      let activeThreadId = this.state.activeThreadId;
      let messages = this.state.messages;
      if (activeThreadId && !threads.some((t) => t.id === activeThreadId)) {
        activeThreadId = null;
        messages = [];
      }

      this.patch({
        profiles,
        personas,
        slashCommands,
        threads,
        selectedProfileId,
        selectedMutationMode: defaultMode,
        activeThreadId,
        messages,
      });

      if (!activeThreadId && threads.length > 0) {
        await this.selectThread(threads[0].id);
      }
    } catch (err) {
      this.patch({ streamError: String(err) });
    }
  }

  async refreshActiveMetadata(lang: string): Promise<void> {
    try {
      const [profiles, personas, slashCommands] = await Promise.all([
        this.transport.listProfiles(),
        this.transport.listPersonas(lang),
        this.transport.listCommands(lang),
      ]);
      let selectedProfileId = this.state.selectedProfileId;
      if (!selectedProfileId || !profiles.some((p) => p.id === selectedProfileId)) {
        const def = profiles.find((p) => p.isDefault) ?? profiles[0] ?? null;
        selectedProfileId = def?.id ?? null;
      }
      this.patch({ profiles, personas, slashCommands, selectedProfileId });
    } catch {
      // Non-fatal saat tab dibuka ulang
    }
  }

  async selectThread(id: string): Promise<void> {
    const th = this.state.threads.find((t) => t.id === id);
    let selectedProfileId = this.state.selectedProfileId;
    let selectedPersonaId = this.state.selectedPersonaId;
    let selectedMutationMode = this.state.selectedMutationMode;
    if (th) {
      if (th.profileId && this.state.profiles.some((p) => p.id === th.profileId)) {
        selectedProfileId = th.profileId;
      }
      if (th.personaId) selectedPersonaId = th.personaId;
      if (th.mutationMode) selectedMutationMode = th.mutationMode;
    }
    this.patch({
      activeThreadId: id,
      selectedProfileId,
      selectedPersonaId,
      selectedMutationMode,
      streamError: null,
      pendingBatch: null,
      compactedEventCount: 0,
    });
    const messages = await this.transport.getMessages(id);
    this.patch({ messages });
  }

  async createNewThread(params: {
    title: string;
    activeSymbol: string;
    activeTimeframe: string;
  }): Promise<AiThread> {
    const defaultMode = this.transport.getDefaultMutationMode();
    const th = await this.transport.createThread({
      title: params.title,
      profileId: this.state.selectedProfileId,
      personaId: this.state.selectedPersonaId,
      mutationMode: defaultMode,
      symbolHint: params.activeSymbol || null,
      timeframeHint: params.activeTimeframe || null,
    });
    this.patch({
      threads: [th, ...this.state.threads],
      activeThreadId: th.id,
      selectedMutationMode: defaultMode,
      messages: [],
      attachments: [],
      pendingBatch: null,
      streamError: null,
      compactedEventCount: 0,
    });
    return th;
  }

  async renameThread(id: string, title: string): Promise<void> {
    const updated = await this.transport.updateThread({ id, title });
    if (updated) {
      this.patch({
        threads: this.state.threads.map((th) => (th.id === id ? updated : th)),
      });
    }
  }

  async deleteThread(id: string): Promise<void> {
    await this.transport.deleteThread(id);
    const threads = this.state.threads.filter((th) => th.id !== id);
    if (this.state.activeThreadId === id) {
      this.patch({ threads, activeThreadId: null, messages: [], pendingBatch: null });
      if (threads.length > 0) await this.selectThread(threads[0].id);
    } else {
      this.patch({ threads });
    }
  }

  async switchProfile(nextId: string): Promise<void> {
    this.patch({ selectedProfileId: nextId });
    if (this.state.activeThreadId) {
      const updated = await this.transport.updateThread({
        id: this.state.activeThreadId,
        profileId: nextId,
      });
      if (updated) {
        this.patch({
          threads: this.state.threads.map((th) => (th.id === updated.id ? updated : th)),
        });
      }
    }
  }

  async switchPersona(nextId: string): Promise<void> {
    this.patch({ selectedPersonaId: nextId });
    if (this.state.activeThreadId) {
      const updated = await this.transport.updateThread({
        id: this.state.activeThreadId,
        personaId: nextId,
      });
      if (updated) {
        this.patch({
          threads: this.state.threads.map((th) => (th.id === updated.id ? updated : th)),
        });
      }
    }
  }

  async switchMutationMode(nextMode: RembugMutationMode): Promise<void> {
    this.patch({ selectedMutationMode: nextMode });
    if (this.state.activeThreadId) {
      const updated = await this.transport.updateThread({
        id: this.state.activeThreadId,
        mutationMode: nextMode,
      });
      if (updated) {
        this.patch({
          threads: this.state.threads.map((th) => (th.id === updated.id ? updated : th)),
        });
      }
    }
  }

  async resolveBatch(decision: {
    approvedIds: string[];
    approveThreadAutonomous: boolean;
    rejectedAll: boolean;
  }): Promise<void> {
    if (!this.state.pendingBatch) return;
    const batchId = this.state.pendingBatch.batchId;
    this.patch({
      pendingBatch: null,
      selectedMutationMode:
        decision.approveThreadAutonomous && !decision.rejectedAll
          ? 'autonomous'
          : this.state.selectedMutationMode,
    });
    await this.transport.resolveMutationBatch(batchId, decision);
  }

  async stop(): Promise<void> {
    const tid = this.state.activeThreadId;
    this.patch({ pendingBatch: null });
    if (tid) {
      await this.transport.cancelStream(tid);
    }
  }

  /** Mengirim pesan + lampiran (termasuk auto-attach snapshot untuk `/visual-audit`). */
  async sendMessage(opts: SendMessageOptions): Promise<boolean> {
    const text = opts.content.trim();
    if ((!text && this.state.attachments.length === 0) || this.state.isStreaming || !this.state.selectedProfileId) {
      return false;
    }

    const activeProfile =
      this.state.profiles.find((p) => p.id === this.state.selectedProfileId) ??
      this.state.profiles[0] ??
      null;

    let sendAttachments = [...this.state.attachments];
    if (
      sendAttachments.length === 0 &&
      activeProfile?.supportsVision &&
      /^\/visual-audit(\s|$)/i.test(text)
    ) {
      try {
        const snap = await this.transport.captureCleanSnapshot();
        sendAttachments.push({
          mimeType: snap.mimeType,
          dataBase64: snap.dataBase64,
          label: `${opts.activeSymbol} ${opts.activeTimeframe}`,
          previewDataUrl: `data:${snap.mimeType};base64,${snap.dataBase64}`,
        });
      } catch {
        // Non-fatal: lanjut kirim teks bila snapshot gagal
      }
    }

    this.patch({
      streamError: null,
      lastFailedPrompt: null,
      compactedEventCount: 0,
      attachments: [],
    });

    let threadId = this.state.activeThreadId;
    if (!threadId) {
      const created = await this.transport.createThread({
        title: (text || opts.activeSymbol || 'Rembug').slice(0, 48),
        profileId: this.state.selectedProfileId,
        personaId: this.state.selectedPersonaId,
        mutationMode: this.state.selectedMutationMode,
        symbolHint: opts.activeSymbol || null,
        timeframeHint: opts.activeTimeframe || null,
      });
      threadId = created.id;
      this.patch({
        threads: [created, ...this.state.threads],
        activeThreadId: created.id,
      });
    }

    const preparedAttachments: Array<{
      mimeType: string;
      dataBase64: string;
      thumbFile?: string | null;
      label?: string | null;
    }> = [];
    for (let i = 0; i < sendAttachments.length; i++) {
      const att = sendAttachments[i];
      let thumbFile: string | null = null;
      const sourceUrl = att.previewDataUrl || `data:${att.mimeType};base64,${att.dataBase64}`;
      const thumbUrl = await this.transport.createThumbnailDataUrl(sourceUrl, 240, 0.72);
      if (thumbUrl) {
        try {
          thumbFile = await this.transport.saveThumbnail(threadId, `t_${Date.now()}_${i}`, thumbUrl);
        } catch {
          thumbFile = null;
        }
      }
      preparedAttachments.push({
        mimeType: att.mimeType,
        dataBase64: att.dataBase64,
        thumbFile,
        label: att.label ?? null,
      });
    }

    const optimisticMsg: AiMessage = {
      id: `temp-${Date.now()}`,
      threadId,
      role: 'user',
      content: text,
      reasoningContent: null,
      attachmentsJson: preparedAttachments.length
        ? JSON.stringify(
            preparedAttachments.map((a) => ({
              mimeType: a.mimeType,
              thumbFile: a.thumbFile,
              label: a.label,
            }))
          )
        : null,
      toolCallsJson: null,
      toolResultsJson: null,
      usageJson: null,
      createdAt: Date.now(),
    };

    this.patch({
      messages: [...this.state.messages, optimisticMsg],
      isStreaming: true,
      streamText: '',
      streamReasoning: '',
      streamTools: [],
      pendingBatch: null,
    });
    opts.onAfterChunk?.();

    try {
      await this.transport.sendMessageStream(
        {
          threadId,
          content: text,
          lang: opts.lang,
          profileId: this.state.selectedProfileId,
          personaId: this.state.selectedPersonaId,
          mutationMode: this.state.selectedMutationMode,
          includeAutoContext: opts.includeAutoContext,
          autoContextText: opts.includeAutoContext ? opts.contextSummary : null,
          symbolHint: opts.activeSymbol || null,
          timeframeHint: opts.activeTimeframe || null,
          attachments: preparedAttachments,
        },
        (ev) => {
          this.applyEvent(ev, text);
          if (
            ev.type === 'text_delta' ||
            ev.type === 'reasoning_delta' ||
            ev.type === 'tool_call_start' ||
            ev.type === 'mutation_approval_required'
          ) {
            opts.onAfterChunk?.();
          }
        }
      );

      const [messages, threads] = await Promise.all([
        this.transport.getMessages(threadId),
        this.transport.listThreads(),
      ]);
      this.patch({ messages, threads });
      return true;
    } catch (err) {
      this.patch({ streamError: String(err), lastFailedPrompt: text });
      return false;
    } finally {
      this.patch({
        isStreaming: false,
        pendingBatch: null,
        streamText: '',
        streamReasoning: '',
        streamTools: [],
      });
      opts.onAfterChunk?.();
    }
  }

  /** Menjalankan ulang jawaban assistant terakhir dengan profil/persona/mode aktif saat ini. */
  async regenerateLast(opts: {
    lang: string;
    includeAutoContext: boolean;
    contextSummary: string;
    onAfterChunk?: () => void;
  }): Promise<boolean> {
    const tid = this.state.activeThreadId;
    if (!tid || !this.state.selectedProfileId || this.state.isStreaming) return false;

    const msgs = [...this.state.messages];
    if (msgs.length > 0 && msgs[msgs.length - 1].role === 'assistant') {
      msgs.pop();
    }

    this.patch({
      messages: msgs,
      streamError: null,
      compactedEventCount: 0,
      isStreaming: true,
      streamText: '',
      streamReasoning: '',
      streamTools: [],
      pendingBatch: null,
    });
    opts.onAfterChunk?.();

    try {
      await this.transport.regenerateLastStream(
        {
          threadId: tid,
          profileId: this.state.selectedProfileId,
          personaId: this.state.selectedPersonaId,
          mutationMode: this.state.selectedMutationMode,
          lang: opts.lang,
          includeAutoContext: opts.includeAutoContext,
          autoContextText: opts.includeAutoContext ? opts.contextSummary : null,
        },
        (ev) => {
          this.applyEvent(ev);
          if (
            ev.type === 'text_delta' ||
            ev.type === 'reasoning_delta' ||
            ev.type === 'tool_call_start' ||
            ev.type === 'mutation_approval_required'
          ) {
            opts.onAfterChunk?.();
          }
        }
      );
      const [messages, threads] = await Promise.all([
        this.transport.getMessages(tid),
        this.transport.listThreads(),
      ]);
      this.patch({ messages, threads });
      return true;
    } catch (err) {
      const messages = await this.transport.getMessages(tid);
      this.patch({ streamError: String(err), messages });
      return false;
    } finally {
      this.patch({
        isStreaming: false,
        pendingBatch: null,
        streamText: '',
        streamReasoning: '',
        streamTools: [],
      });
      opts.onAfterChunk?.();
    }
  }

  async estimateToolset(params: {
    profile: AiProfilePublic | null;
    mutationMode: RembugMutationMode;
    contextWindow: number;
  }): Promise<number> {
    if (!params.profile) return 0;
    try {
      const res = await this.transport.estimateToolsetTokens({
        toolsetProfile: params.profile.toolsetProfile,
        mutationMode: params.mutationMode,
        contextWindow: params.contextWindow,
        supportsTools: params.profile.supportsTools,
      });
      return res.estimatedTokens;
    } catch {
      return 0;
    }
  }

  renderMarkdown(threadId: string, lang: string): Promise<string> {
    return this.transport.renderThreadMarkdown(threadId, lang);
  }

  exportMarkdown(threadId: string, lang: string): Promise<string | null> {
    return this.transport.exportThreadMarkdown(threadId, lang);
  }
}
