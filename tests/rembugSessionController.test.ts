import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  AiMessage,
  AiProfilePublic,
  AiStreamEvent,
  AiThread,
  RembugSlashCommandView,
} from '../src/lib/services/aiChatService';
import {
  REMBUG_MAX_FILE_BYTES,
  RembugSessionController,
  computeRembugContextMetrics,
  createInitialRembugState,
  filterRembugSlashCommands,
  reduceRembugStreamEvent,
  shouldShowSlashMutationHint,
  validateRembugImageCandidate,
  type RembugTransportPort,
} from '../src/lib/services/rembugSessionController';

function makeProfile(overrides: Partial<AiProfilePublic> = {}): AiProfilePublic {
  return {
    id: 'p1',
    name: 'Local Ollama',
    protocol: 'openai_compat',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5',
    hasApiKey: false,
    apiKeyHint: '',
    allowInsecureHttp: false,
    supportsTools: true,
    supportsVision: true,
    toolsetProfile: 'core_read_only',
    temperature: 0.2,
    maxTokens: 1024,
    contextWindow: 16384,
    isDefault: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeThread(overrides: Partial<AiThread> = {}): AiThread {
  return {
    id: 't1',
    title: 'BTC Setup',
    profileId: 'p1',
    personaId: 'kresna',
    mutationMode: 'ask',
    symbolHint: 'BTCUSDT',
    timeframeHint: '1h',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function makeFakeTransport(overrides: Partial<RembugTransportPort> = {}) {
  const calls = {
    captureCleanSnapshot: 0,
    saveThumbnail: 0,
    resolveMutationBatch: [] as Array<{ batchId: string; decision: unknown }>,
    regenerateLastStream: 0,
  };
  const transport: RembugTransportPort = {
    listProfiles: async () => [makeProfile()],
    listPersonas: async () => [],
    listCommands: async () => [],
    listThreads: async () => [makeThread()],
    getMessages: async () => [],
    createThread: async (input) => makeThread({ id: 't-new', title: input.title }),
    updateThread: async (input) => makeThread({ id: input.id, title: input.title ?? 'BTC Setup' }),
    deleteThread: async () => true,
    sendMessageStream: async (_input, onEvent) => {
      onEvent({ type: 'text_delta', delta: 'Analisa ' });
      onEvent({ type: 'text_delta', delta: 'selesai.' });
      onEvent({ type: 'done', message_id: 'm2', finish_reason: 'stop' });
    },
    regenerateLastStream: async (_input, onEvent) => {
      calls.regenerateLastStream += 1;
      onEvent({ type: 'text_delta', delta: 'Versi baru.' });
      onEvent({ type: 'done', message_id: 'm3', finish_reason: 'stop' });
    },
    cancelStream: async () => true,
    resolveMutationBatch: async (batchId, decision) => {
      calls.resolveMutationBatch.push({ batchId, decision });
      return true;
    },
    captureCleanSnapshot: async () => {
      calls.captureCleanSnapshot += 1;
      return { mimeType: 'image/png', dataBase64: 'AAAA' };
    },
    createThumbnailDataUrl: async () => 'data:image/jpeg;base64,BBB',
    saveThumbnail: async () => {
      calls.saveThumbnail += 1;
      return 'thumb_1.jpg';
    },
    estimateToolsetTokens: async () => ({
      toolCount: 8,
      estimatedTokens: 900,
      isCompact: true,
    }),
    renderThreadMarkdown: async () => '# Thread',
    exportThreadMarkdown: async () => '/tmp/thread.md',
    getDefaultMutationMode: () => 'ask',
    ...overrides,
  };
  return { transport, calls };
}

describe('rembugSessionController', () => {
  it('mereduksi stream event secara deterministik termasuk tool, approval, dan compaction', () => {
    let state = createInitialRembugState();
    const events: AiStreamEvent[] = [
      { type: 'reasoning_delta', delta: 'Cek HTF.' },
      { type: 'text_delta', delta: 'Setup valid.' },
      { type: 'tool_call_start', id: 'tc1', name: 'get_ohlcv_candles', arguments: { symbol: 'BTCUSDT' } },
      { type: 'tool_call_result', id: 'tc1', name: 'get_ohlcv_candles', ok: true, duration_ms: 42, summary: '200 bar' },
      {
        type: 'mutation_approval_required',
        batch_id: 'mb1',
        actions: [{ id: 'a1', name: 'add_chart_drawings', arguments: {} }],
      },
      { type: 'context_compacted', dropped_messages: 2, compacted_tool_outputs: 1, estimated_tokens: 9000, context_window: 16384 },
    ];
    for (const ev of events) {
      state = reduceRembugStreamEvent(state, ev);
    }
    assert.equal(state.streamReasoning, 'Cek HTF.');
    assert.equal(state.streamText, 'Setup valid.');
    assert.equal(state.streamTools[0].status, 'ok');
    assert.equal(state.streamTools[0].durationMs, 42);
    assert.equal(state.streamTools[0].summary, '200 bar');
    assert.equal(state.pendingBatch?.batchId, 'mb1');
    assert.equal(state.compactedEventCount, 1);

    state = reduceRembugStreamEvent(state, {
      type: 'mutation_batch_resolved',
      batch_id: 'mb1',
      approved_count: 1,
      rejected_count: 0,
      escalated_autonomous: true,
    });
    assert.equal(state.pendingBatch, null);
    assert.equal(state.selectedMutationMode, 'autonomous');
  });

  it('memvalidasi lampiran gambar terhadap batas MIME, jumlah, dan ukuran', () => {
    assert.equal(validateRembugImageCandidate({ type: 'image/png', size: 1024 }, 0), 'ok');
    assert.equal(validateRembugImageCandidate({ type: 'image/gif', size: 1024 }, 0), 'invalid_mime');
    assert.equal(validateRembugImageCandidate({ type: 'image/png', size: 1024 }, 3), 'max_count');
    assert.equal(
      validateRembugImageCandidate({ type: 'image/jpeg', size: REMBUG_MAX_FILE_BYTES + 1 }, 0),
      'max_file_size'
    );
    assert.equal(
      validateRembugImageCandidate(
        { type: 'image/webp', size: REMBUG_MAX_FILE_BYTES },
        2,
        REMBUG_MAX_FILE_BYTES + 100
      ),
      'max_total_size'
    );
  });

  it('menyaring slash command dan menampilkan hint mutasi saat mode read_only', () => {
    const cmds: RembugSlashCommandView[] = [
      {
        id: '1',
        slug: 'analyze',
        name: 'Analyze',
        description: '',
        template: '',
        isBuiltin: true,
        forkedFrom: null,
        autoAttachSnapshot: false,
        prefersMutations: false,
      },
      {
        id: '2',
        slug: 'annotate',
        name: 'Annotate',
        description: '',
        template: '',
        isBuiltin: true,
        forkedFrom: null,
        autoAttachSnapshot: false,
        prefersMutations: true,
      },
    ];
    assert.deepEqual(filterRembugSlashCommands('/ann', cmds).map((c) => c.slug), ['annotate']);
    assert.deepEqual(filterRembugSlashCommands('/annotate extra', cmds), []);
    assert.equal(shouldShowSlashMutationHint('/annotate BTC', cmds, 'read_only'), true);
    assert.equal(shouldShowSlashMutationHint('/annotate BTC', cmds, 'ask'), false);
    assert.equal(shouldShowSlashMutationHint('/analyze', cmds, 'read_only'), false);
  });

  it('menjalankan siklus penuh: refresh -> send -> auto-attach visual-audit -> resolve batch -> regenerate', async () => {
    const stored: AiMessage[] = [
      {
        id: 'm1',
        threadId: 't1',
        role: 'user',
        content: '/visual-audit BTC',
        reasoningContent: null,
        attachmentsJson: null,
        toolCallsJson: null,
        toolResultsJson: null,
        usageJson: null,
        createdAt: 1,
      },
      {
        id: 'm2',
        threadId: 't1',
        role: 'assistant',
        content: 'Analisa selesai.',
        reasoningContent: null,
        attachmentsJson: null,
        toolCallsJson: null,
        toolResultsJson: null,
        usageJson: JSON.stringify({ promptTokens: 400, completionTokens: 100, cachedTokens: 200 }),
        createdAt: 2,
      },
    ];
    const { transport, calls } = makeFakeTransport({
      getMessages: async () => stored,
    });
    const ctrl = new RembugSessionController(transport);

    await ctrl.refreshCatalogs('id');
    assert.equal(ctrl.getState().activeThreadId, 't1');

    const ok = await ctrl.sendMessage({
      content: '/visual-audit BTC',
      lang: 'id',
      includeAutoContext: true,
      contextSummary: 'BTCUSDT 1h',
      activeSymbol: 'BTCUSDT',
      activeTimeframe: '1h',
    });
    assert.equal(ok, true);
    assert.equal(calls.captureCleanSnapshot, 1);
    assert.equal(calls.saveThumbnail, 1);
    assert.equal(ctrl.getState().isStreaming, false);
    assert.equal(ctrl.getState().messages.length, 2);

    const metrics = computeRembugContextMetrics({
      profile: ctrl.getState().profiles[0],
      messages: ctrl.getState().messages,
      draftText: 'lanjut',
      attachmentsCount: 0,
      toolSchemaTokens: 900,
    });
    assert.equal(metrics.threadUsageSummary.cachedTokens, 200);
    assert.equal(metrics.contextHighWarning, false);

    ctrl.applyEvent({
      type: 'mutation_approval_required',
      batch_id: 'mb-x',
      actions: [{ id: 'a1', name: 'create_price_alert', arguments: {} }],
    });
    await ctrl.resolveBatch({
      approvedIds: ['a1'],
      approveThreadAutonomous: true,
      rejectedAll: false,
    });
    assert.deepEqual(calls.resolveMutationBatch, [
      {
        batchId: 'mb-x',
        decision: { approvedIds: ['a1'], approveThreadAutonomous: true, rejectedAll: false },
      },
    ]);
    assert.equal(ctrl.getState().selectedMutationMode, 'autonomous');

    const regenOk = await ctrl.regenerateLast({
      lang: 'id',
      includeAutoContext: true,
      contextSummary: 'BTCUSDT 1h',
    });
    assert.equal(regenOk, true);
    assert.equal(calls.regenerateLastStream, 1);
  });
});
