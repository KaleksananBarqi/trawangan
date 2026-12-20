<script lang="ts">
  import { onMount, tick } from 'svelte';
  import {
    History,
    Plus,
    Settings,
    Send,
    Square,
    RotateCcw,
    Camera,
    Paperclip,
    Info,
    Download,
    Copy,
    Check,
  } from '@lucide/svelte';
  import {
    aggregateThreadUsage,
    buildChartContextSummary,
    cancelAiStream,
    captureCleanChartSnapshot,
    createAiThread,
    createThumbnailDataUrl,
    deleteAiThread,
    estimateDraftTokens,
    estimateToolsetTokens,
    exportThreadMarkdown,
    formatTokenCount,
    getAiMessages,
    getDefaultRembugMutationMode,
    listAiCommands,
    listAiPersonas,
    listAiProfiles,
    listAiThreads,
    parseStoredToolCalls,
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
    type AiThread,
    type ImageAttachmentInput,
    type PendingMutationBatch,
    type RembugPersonaView,
    type RembugSlashCommandView,
  } from '../../services/aiChatService';
  import { currentLanguage, t, tr } from '../../i18n';
  import ContextPill from './ContextPill.svelte';
  import MessageBubble from './MessageBubble.svelte';
  import ThreadDrawer from './ThreadDrawer.svelte';
  import SlashCommandMenu from './SlashCommandMenu.svelte';
  import AttachmentStrip from './AttachmentStrip.svelte';
  import MutationConfirmCard from './MutationConfirmCard.svelte';

  const MAX_ATTACHMENTS = 3;
  const MAX_FILE_BYTES = 2 * 1024 * 1024;

  interface Props {
    isActive?: boolean;
    activeSymbol: string;
    activeProviderId?: string;
    activeTimeframe?: string;
    currentPrice?: number | null;
    indicatorsCount?: number;
    plansCount?: number;
    onOpenSettings?: () => void;
    onPreviewPlan?: (rawText: string) => void;
    onOpenPineDraft?: (code: string) => void;
  }

  let {
    isActive = false,
    activeSymbol,
    activeProviderId = 'binance',
    activeTimeframe = '1h',
    currentPrice = null,
    indicatorsCount = 0,
    plansCount = 0,
    onOpenSettings,
    onPreviewPlan,
    onOpenPineDraft,
  }: Props = $props();

  let profiles = $state<AiProfilePublic[]>([]);
  let personas = $state<RembugPersonaView[]>([]);
  let slashCommands = $state<RembugSlashCommandView[]>([]);
  let threads = $state<AiThread[]>([]);
  let messages = $state<AiMessage[]>([]);

  let activeThreadId = $state<string | null>(null);
  let selectedProfileId = $state<string | null>(null);
  let selectedPersonaId = $state<string>('kresna');
  let selectedMutationMode = $state<'read_only' | 'ask' | 'autonomous'>('ask');

  let showThreads = $state(false);
  let includeAutoContext = $state(true);
  let draftInput = $state('');
  let attachments = $state<ImageAttachmentInput[]>([]);
  let fileInputEl = $state<HTMLInputElement | null>(null);
  let softHint = $state<string | null>(null);

  let isStreaming = $state(false);
  let streamText = $state('');
  let streamReasoning = $state('');
  let streamTools = $state<ActiveToolCallItem[]>([]);
  let pendingBatch = $state<PendingMutationBatch | null>(null);
  let streamError = $state<string | null>(null);
  let lastFailedPrompt = $state<string | null>(null);
  let compactedNotice = $state<string | null>(null);
  let copiedMarkdown = $state(false);
  let showTokenPopover = $state(false);
  let toolSchemaTokens = $state(0);
  let exportNotice = $state<string | null>(null);

  let slashMenuIndex = $state(0);
  let feedEl = $state<HTMLDivElement | null>(null);

  function applyStreamEvent(
    ev: import('../../services/aiChatService').AiStreamEvent,
    retryPrompt?: string
  ) {
    if (ev.type === 'text_delta') {
      streamText += ev.delta;
      void scrollToBottom();
    } else if (ev.type === 'reasoning_delta') {
      streamReasoning += ev.delta;
      void scrollToBottom();
    } else if (ev.type === 'tool_call_start') {
      streamTools = [
        ...streamTools,
        { id: ev.id, name: ev.name, arguments: ev.arguments, status: 'running' },
      ];
      void scrollToBottom();
    } else if (ev.type === 'tool_call_result') {
      streamTools = streamTools.map((tc) =>
        tc.id === ev.id
          ? { ...tc, status: ev.ok ? 'ok' : 'error', durationMs: ev.duration_ms, summary: ev.summary }
          : tc
      );
    } else if (ev.type === 'mutation_approval_required') {
      pendingBatch = { batchId: ev.batch_id, actions: ev.actions };
      void scrollToBottom();
    } else if (ev.type === 'mutation_batch_resolved') {
      pendingBatch = null;
      if (ev.escalated_autonomous) {
        selectedMutationMode = 'autonomous';
      }
    } else if (ev.type === 'context_compacted') {
      compactedNotice = $tr(
        'Konteks lawas dipadhetke ben muat nang jendela model.',
        'Konteks lama dipadatkan agar muat di jendela model.',
        'Older context was compacted to fit the model window.'
      );
    } else if (ev.type === 'error') {
      streamError = ev.message;
      if (retryPrompt) lastFailedPrompt = retryPrompt;
    }
  }

  const contextSummary = $derived(
    buildChartContextSummary({
      providerId: activeProviderId,
      symbol: activeSymbol,
      timeframe: activeTimeframe,
      lastPrice: currentPrice,
      indicatorsCount,
      plansCount,
    })
  );

  const activeProfile = $derived(
    profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null
  );

  const activePersona = $derived(
    personas.find((p) => p.id === selectedPersonaId) ?? personas[0] ?? null
  );

  const activeContextWindow = $derived(resolveProfileContextWindow(activeProfile));

  const threadUsageSummary = $derived(aggregateThreadUsage(messages));

  const estimatedContextTokens = $derived(
    estimateDraftTokens({
      messages,
      draftText: draftInput,
      attachmentsCount: attachments.length,
      toolSchemaTokens,
    })
  );

  const contextRatio = $derived(
    activeContextWindow > 0 ? Math.min(1, estimatedContextTokens / activeContextWindow) : 0
  );

  const contextHighWarning = $derived(contextRatio >= 0.8);

  const lastAssistantMsgId = $derived.by<string | null>(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  });

  // Perbarui estimasi beban token schema tool aktif saat profil / mode berubah
  $effect(() => {
    const prof = activeProfile;
    const mode = selectedMutationMode;
    const cw = activeContextWindow;
    if (!prof) {
      toolSchemaTokens = 0;
      return;
    }
    void estimateToolsetTokens({
      toolsetProfile: prof.toolsetProfile,
      mutationMode: mode,
      contextWindow: cw,
      supportsTools: prof.supportsTools,
    })
      .then((res) => {
        toolSchemaTokens = res.estimatedTokens;
      })
      .catch(() => {
        toolSchemaTokens = 0;
      });
  });

  // Autocomplete `/` ketika user mengetik `/slug` di awal composer
  const slashQuery = $derived.by<string | null>(() => {
    const trimmed = draftInput.trimStart();
    if (!trimmed.startsWith('/')) return null;
    if (/\s/.test(trimmed)) return null;
    return trimmed.slice(1).toLowerCase();
  });

  const filteredSlashCommands = $derived.by<RembugSlashCommandView[]>(() => {
    if (slashQuery === null) return [];
    return slashCommands.filter((c) => c.slug.toLowerCase().includes(slashQuery));
  });

  $effect(() => {
    if (filteredSlashCommands.length === 0) {
      slashMenuIndex = 0;
    } else if (slashMenuIndex >= filteredSlashCommands.length) {
      slashMenuIndex = 0;
    }
  });

  // Catatan ringan jika user memilih /annotate atau /build-plan saat thread masih Read-Only
  $effect(() => {
    const trimmed = draftInput.trimStart();
    if (!trimmed.startsWith('/')) {
      softHint = null;
      return;
    }
    const slug = trimmed.split(/\s+/)[0].slice(1).toLowerCase();
    const matched = slashCommands.find((c) => c.slug.toLowerCase() === slug);
    if (matched?.prefersMutations && selectedMutationMode === 'read_only') {
      softHint = $tr(
        'Command iki butuh izin mutasi. Ganti mode nang header menyang Ask utawa Auto ben iso nggambar nang chart.',
        'Command ini membutuhkan izin mutasi. Ubah mode di header ke Ask atau Auto agar dapat menggambar ke chart.',
        'This command needs mutation permission. Switch the header mode to Ask or Auto to draw on the canvas.'
      );
    } else {
      softHint = null;
    }
  });

  async function refreshCatalogs() {
    try {
      const [profs, pers, cmds, ths] = await Promise.all([
        listAiProfiles(),
        listAiPersonas($currentLanguage),
        listAiCommands($currentLanguage),
        listAiThreads(),
      ]);
      profiles = profs;
      personas = pers;
      slashCommands = cmds;
      threads = ths;
      selectedMutationMode = getDefaultRembugMutationMode();

      if (!selectedProfileId || !profs.some((p) => p.id === selectedProfileId)) {
        const def = profs.find((p) => p.isDefault) ?? profs[0] ?? null;
        selectedProfileId = def?.id ?? null;
      }

      if (activeThreadId && !ths.some((t) => t.id === activeThreadId)) {
        activeThreadId = null;
        messages = [];
      }
      if (!activeThreadId && ths.length > 0) {
        await selectThread(ths[0].id);
      }
    } catch (err) {
      streamError = String(err);
    }
  }

  onMount(() => {
    void refreshCatalogs();
  });

  $effect(() => {
    if (isActive) {
      void Promise.all([
        listAiProfiles(),
        listAiPersonas($currentLanguage),
        listAiCommands($currentLanguage),
      ])
        .then(([profs, pers, cmds]) => {
          profiles = profs;
          personas = pers;
          slashCommands = cmds;
          if (!selectedProfileId || !profs.some((p) => p.id === selectedProfileId)) {
            const def = profs.find((p) => p.isDefault) ?? profs[0] ?? null;
            selectedProfileId = def?.id ?? null;
          }
        })
        .catch(() => {});
    }
  });

  async function scrollToBottom() {
    await tick();
    if (feedEl) {
      feedEl.scrollTop = feedEl.scrollHeight;
    }
  }

  async function selectThread(id: string) {
    activeThreadId = id;
    streamError = null;
    pendingBatch = null;
    compactedNotice = null;
    showTokenPopover = false;
    const th = threads.find((t) => t.id === id);
    if (th) {
      if (th.profileId && profiles.some((p) => p.id === th.profileId)) {
        selectedProfileId = th.profileId;
      }
      if (th.personaId) selectedPersonaId = th.personaId;
      if (th.mutationMode) selectedMutationMode = th.mutationMode;
    }
    messages = await getAiMessages(id);
    showThreads = false;
    await scrollToBottom();
  }

  async function handleNewThread() {
    const defaultMode = getDefaultRembugMutationMode();
    const th = await createAiThread({
      title: $tr('Rembug Anyar', 'Diskusi Baru', 'New Thread'),
      profileId: selectedProfileId,
      personaId: selectedPersonaId,
      mutationMode: defaultMode,
      symbolHint: activeSymbol || null,
      timeframeHint: activeTimeframe || null,
    });
    threads = [th, ...threads];
    activeThreadId = th.id;
    selectedMutationMode = defaultMode;
    messages = [];
    attachments = [];
    pendingBatch = null;
    streamError = null;
    compactedNotice = null;
    showTokenPopover = false;
    showThreads = false;
  }

  async function handleCopyThreadMarkdown() {
    if (!activeThreadId) return;
    try {
      const md = await renderThreadMarkdown(activeThreadId, $currentLanguage);
      await navigator.clipboard.writeText(md);
      copiedMarkdown = true;
      setTimeout(() => (copiedMarkdown = false), 1500);
    } catch (err) {
      streamError = String(err);
    }
  }

  async function handleExportThreadMarkdown(targetId?: string) {
    const tid = targetId ?? activeThreadId;
    if (!tid) return;
    try {
      const savedPath = await exportThreadMarkdown(tid, $currentLanguage);
      if (savedPath) {
        exportNotice = $tr(
          'Thread berhasil diekspor menyang Markdown.',
          'Thread berhasil diekspor ke Markdown.',
          'Thread exported to Markdown.'
        );
        setTimeout(() => (exportNotice = null), 2600);
      }
    } catch (err) {
      streamError = String(err);
    }
  }

  async function handleRegenerateLast() {
    if (!activeThreadId || !selectedProfileId || isStreaming) return;
    streamError = null;
    compactedNotice = null;
    isStreaming = true;
    streamText = '';
    streamReasoning = '';
    streamTools = [];
    pendingBatch = null;

    // Singkirkan sementara bubble assistant terakhir di tampilan lokal
    const idx = messages.length - 1;
    if (idx >= 0 && messages[idx].role === 'assistant') {
      messages = messages.slice(0, idx);
    }
    await scrollToBottom();

    const tid = activeThreadId;
    try {
      await regenerateLastResponseStream(
        {
          threadId: tid,
          profileId: selectedProfileId,
          personaId: selectedPersonaId,
          mutationMode: selectedMutationMode,
          lang: $currentLanguage,
          includeAutoContext,
          autoContextText: includeAutoContext ? contextSummary : null,
        },
        (ev) => applyStreamEvent(ev)
      );
      messages = await getAiMessages(tid);
      threads = await listAiThreads();
    } catch (err) {
      streamError = String(err);
      messages = await getAiMessages(tid);
    } finally {
      isStreaming = false;
      pendingBatch = null;
      streamText = '';
      streamReasoning = '';
      streamTools = [];
      await scrollToBottom();
    }
  }

  async function handleRenameThread(id: string, title: string) {
    const updated = await updateAiThread({ id, title });
    if (updated) threads = threads.map((th) => (th.id === id ? updated : th));
  }

  async function handleDeleteThread(id: string) {
    await deleteAiThread(id);
    threads = threads.filter((th) => th.id !== id);
    if (activeThreadId === id) {
      activeThreadId = null;
      messages = [];
      pendingBatch = null;
      if (threads.length > 0) await selectThread(threads[0].id);
    }
  }

  async function handleProfileSwitch(nextId: string) {
    selectedProfileId = nextId;
    if (activeThreadId) {
      const updated = await updateAiThread({ id: activeThreadId, profileId: nextId });
      if (updated) threads = threads.map((th) => (th.id === updated.id ? updated : th));
    }
  }

  async function handlePersonaSwitch(nextId: string) {
    selectedPersonaId = nextId;
    if (activeThreadId) {
      const updated = await updateAiThread({ id: activeThreadId, personaId: nextId });
      if (updated) threads = threads.map((th) => (th.id === updated.id ? updated : th));
    }
  }

  async function handleMutationModeSwitch(nextMode: 'read_only' | 'ask' | 'autonomous') {
    selectedMutationMode = nextMode;
    if (activeThreadId) {
      const updated = await updateAiThread({ id: activeThreadId, mutationMode: nextMode });
      if (updated) threads = threads.map((th) => (th.id === updated.id ? updated : th));
    }
  }

  function applySlashCommand(cmd: RembugSlashCommandView) {
    draftInput = `/${cmd.slug} `;
    slashMenuIndex = 0;
  }

  async function handleAttachChartSnapshot() {
    if (attachments.length >= MAX_ATTACHMENTS) {
      streamError = $tr(
        'Maksimal 3 lampiran gambar per pesan.',
        'Maksimal 3 lampiran gambar per pesan.',
        'Maximum 3 image attachments per message.'
      );
      return;
    }
    try {
      const snap = await captureCleanChartSnapshot();
      const previewUrl = `data:${snap.mimeType};base64,${snap.dataBase64}`;
      attachments = [
        ...attachments,
        {
          mimeType: snap.mimeType,
          dataBase64: snap.dataBase64,
          label: `${activeSymbol} ${activeTimeframe}`,
          previewDataUrl: previewUrl,
        },
      ];
      streamError = null;
    } catch (err) {
      streamError = String(err);
    }
  }

  async function addImageFile(file: File) {
    if (attachments.length >= MAX_ATTACHMENTS) {
      streamError = $tr(
        'Maksimal 3 lampiran gambar per pesan.',
        'Maksimal 3 lampiran gambar per pesan.',
        'Maximum 3 image attachments per message.'
      );
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      streamError = $tr(
        'Format gambar kudu PNG, JPEG, utawa WebP.',
        'Format gambar harus PNG, JPEG, atau WebP.',
        'Image format must be PNG, JPEG, or WebP.'
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      streamError = $tr(
        'Ukuran gambar maksimal 2 MB.',
        'Ukuran gambar maksimal 2 MB.',
        'Maximum image size is 2 MB.'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const b64 = dataUrl.split(',')[1] || '';
      if (!b64) return;
      attachments = [
        ...attachments,
        {
          mimeType: file.type,
          dataBase64: b64,
          label: file.name || 'image',
          previewDataUrl: dataUrl,
        },
      ];
    };
    reader.readAsDataURL(file);
  }

  function handlePaste(e: ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          void addImageFile(f);
        }
      }
    }
  }

  function handleFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const files = input.files;
    if (files) {
      for (const f of Array.from(files)) {
        void addImageFile(f);
      }
    }
    input.value = '';
  }

  async function handleResolveBatch(decision: {
    approvedIds: string[];
    approveThreadAutonomous: boolean;
    rejectedAll: boolean;
  }) {
    if (!pendingBatch) return;
    const batchId = pendingBatch.batchId;
    pendingBatch = null;
    if (decision.approveThreadAutonomous && !decision.rejectedAll) {
      selectedMutationMode = 'autonomous';
    }
    await resolveMutationBatch(batchId, decision);
  }

  async function handleSend(overrideText?: string) {
    const text = (overrideText ?? draftInput).trim();
    if ((!text && attachments.length === 0) || isStreaming || !selectedProfileId) return;

    streamError = null;
    lastFailedPrompt = null;
    compactedNotice = null;
    if (!overrideText) draftInput = '';

    // Khusus `/visual-audit`: auto-attach snapshot chart clean bila profil mendukung vision & belum ada lampiran
    let sendAttachments = [...attachments];
    if (
      sendAttachments.length === 0 &&
      activeProfile?.supportsVision &&
      /^\/visual-audit(\s|$)/i.test(text)
    ) {
      try {
        const snap = await captureCleanChartSnapshot();
        sendAttachments.push({
          mimeType: snap.mimeType,
          dataBase64: snap.dataBase64,
          label: `${activeSymbol} ${activeTimeframe}`,
          previewDataUrl: `data:${snap.mimeType};base64,${snap.dataBase64}`,
        });
      } catch {
        // Non-fatal: lanjut kirim teks bila snapshot gagal
      }
    }
    attachments = [];

    let threadId = activeThreadId;
    if (!threadId) {
      const created = await createAiThread({
        title: (text || activeSymbol || 'Rembug').slice(0, 48),
        profileId: selectedProfileId,
        personaId: selectedPersonaId,
        mutationMode: selectedMutationMode,
        symbolHint: activeSymbol || null,
        timeframeHint: activeTimeframe || null,
      });
      threads = [created, ...threads];
      activeThreadId = created.id;
      threadId = created.id;
    }

    // Simpan thumbnail JPEG kecil (< 25 KB, lebar <= 240px) di folder lokal non-SQLite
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
      const thumbUrl = await createThumbnailDataUrl(sourceUrl, 240, 0.72);
      if (thumbUrl) {
        try {
          thumbFile = await saveRembugThumbnail(threadId, `t_${Date.now()}_${i}`, thumbUrl);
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

    messages = [
      ...messages,
      {
        id: `temp-${Date.now()}`,
        threadId,
        role: 'user',
        content: text,
        reasoningContent: null,
        attachmentsJson: preparedAttachments.length
          ? JSON.stringify(preparedAttachments.map((a) => ({ mimeType: a.mimeType, thumbFile: a.thumbFile, label: a.label })))
          : null,
        toolCallsJson: null,
        toolResultsJson: null,
        usageJson: null,
        createdAt: Date.now(),
      },
    ];
    isStreaming = true;
    streamText = '';
    streamReasoning = '';
    streamTools = [];
    pendingBatch = null;
    await scrollToBottom();

    try {
      await sendAiMessageStream(
        {
          threadId,
          content: text,
          lang: $currentLanguage,
          profileId: selectedProfileId,
          personaId: selectedPersonaId,
          mutationMode: selectedMutationMode,
          includeAutoContext,
          autoContextText: includeAutoContext ? contextSummary : null,
          symbolHint: activeSymbol || null,
          timeframeHint: activeTimeframe || null,
          attachments: preparedAttachments,
        },
        (ev) => applyStreamEvent(ev, text)
      );

      messages = await getAiMessages(threadId);
      threads = await listAiThreads();
    } catch (err) {
      streamError = String(err);
      lastFailedPrompt = text;
    } finally {
      isStreaming = false;
      pendingBatch = null;
      streamText = '';
      streamReasoning = '';
      streamTools = [];
      await scrollToBottom();
    }
  }

  async function handleStop() {
    pendingBatch = null;
    if (activeThreadId) {
      await cancelAiStream(activeThreadId);
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (filteredSlashCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        slashMenuIndex = (slashMenuIndex + 1) % filteredSlashCommands.length;
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        slashMenuIndex =
          (slashMenuIndex - 1 + filteredSlashCommands.length) % filteredSlashCommands.length;
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        applySlashCommand(filteredSlashCommands[slashMenuIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        draftInput = '';
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    } else if (e.key === 'Escape' && showThreads) {
      showThreads = false;
    }
  }
</script>

<section class="rembug-tab" aria-label="Rembug">
  <header class="rembug-header">
    <div class="title-group">
      <span class="brand-title">{$t('rembug.title')}</span>
      <select
        class="mode-select mono-nums"
        class:ask={selectedMutationMode === 'ask'}
        class:auto={selectedMutationMode === 'autonomous'}
        value={selectedMutationMode}
        onchange={(e) =>
          handleMutationModeSwitch(
            (e.currentTarget as HTMLSelectElement).value as 'read_only' | 'ask' | 'autonomous'
          )}
        aria-label={$tr('Kebijakan mutasi Rembug', 'Kebijakan mutasi Rembug', 'Rembug Mutation Policy')}
      >
        <option value="read_only">RO</option>
        <option value="ask">ASK</option>
        <option value="autonomous">AUTO</option>
      </select>
    </div>
    <div class="header-actions">
      {#if activeThreadId && messages.length > 0}
        <button
          type="button"
          class="h-btn"
          onclick={handleCopyThreadMarkdown}
          aria-label={$tr('Salin Markdown', 'Salin Markdown', 'Copy Markdown')}
          title={$tr('Salin thread dadi Markdown', 'Salin thread sebagai Markdown', 'Copy thread as Markdown')}
        >
          {#if copiedMarkdown}
            <Check size={13} />
          {:else}
            <Copy size={13} />
          {/if}
        </button>
        <button
          type="button"
          class="h-btn"
          onclick={() => handleExportThreadMarkdown()}
          aria-label={$tr('Ekspor Markdown', 'Ekspor Markdown', 'Export Markdown')}
          title={$tr('Ekspor thread dadi file .md', 'Ekspor thread ke file .md', 'Export thread to .md file')}
        >
          <Download size={13} />
        </button>
      {/if}
      <button
        type="button"
        class="h-btn"
        class:active={showThreads}
        onclick={() => (showThreads = !showThreads)}
        aria-label={$tr('Riwayat', 'Riwayat', 'Threads')}
        title={$tr('Riwayat Rembug', 'Riwayat Rembug', 'Rembug Threads')}
      >
        <History size={14} />
      </button>
      <button
        type="button"
        class="h-btn"
        onclick={handleNewThread}
        aria-label={$tr('Anyar', 'Baru', 'New')}
        title={$tr('Thread Anyar', 'Thread Baru', 'New Thread')}
      >
        <Plus size={14} />
      </button>
      <button
        type="button"
        class="h-btn"
        onclick={() => onOpenSettings?.()}
        aria-label={$tr('Setelan Rembug', 'Pengaturan Rembug', 'Rembug Settings')}
        title={$tr('Setelan Rembug', 'Pengaturan Rembug', 'Rembug Settings')}
      >
        <Settings size={14} />
      </button>
    </div>
  </header>

  {#if profiles.length > 0}
    <div class="switcher-bar">
      <select
        class="compact-select"
        value={selectedProfileId ?? ''}
        onchange={(e) => handleProfileSwitch((e.currentTarget as HTMLSelectElement).value)}
        aria-label={$tr('Pilih model', 'Pilih profil model', 'Select model profile')}
      >
        {#each profiles as prof (prof.id)}
          <option value={prof.id}>{prof.name} ({prof.model})</option>
        {/each}
      </select>

      <select
        class="compact-select persona-select"
        value={selectedPersonaId}
        onchange={(e) => handlePersonaSwitch((e.currentTarget as HTMLSelectElement).value)}
        aria-label={$tr('Pilih persona', 'Pilih persona', 'Select persona')}
      >
        {#each personas as pers (pers.id)}
          <option value={pers.id}>{pers.name}</option>
        {/each}
      </select>
    </div>
  {/if}

  {#if showThreads}
    <ThreadDrawer
      {threads}
      {activeThreadId}
      {activeSymbol}
      onSelect={selectThread}
      onCreate={handleNewThread}
      onRename={handleRenameThread}
      onDelete={handleDeleteThread}
      onExport={(id) => handleExportThreadMarkdown(id)}
      onClose={() => (showThreads = false)}
    />
  {/if}

  <div class="rembug-feed" bind:this={feedEl}>
    {#if profiles.length === 0}
      <div class="empty-state">
        <div class="empty-glyph">ꦫꦼꦩ꧀ꦧꦸꦒ꧀</div>
        <h3 class="empty-title">{$t('rembug.emptyNoProfileTitle')}</h3>
        <p class="empty-desc">{$t('rembug.emptyNoProfileDesc')}</p>
        <button type="button" class="setup-btn" onclick={() => onOpenSettings?.()}>
          <Settings size={13} />
          <span>{$t('rembug.openSettingsBtn')}</span>
        </button>
      </div>
    {:else if messages.length === 0 && !isStreaming}
      <div class="empty-state">
        <div class="empty-glyph">{activePersona?.scriptGlyph || 'ꦏꦽꦱ꧀ꦤ'}</div>
        <h3 class="empty-title">{activePersona?.name || 'Kresna'}</h3>
        <p class="empty-desc">{activePersona?.description || $t('rembug.emptyReadyDesc')}</p>
        <p class="empty-tip">{$tr('Ketik / gawe slash command', 'Ketik / untuk slash command', 'Type / for slash commands')}</p>
      </div>
    {:else}
      {#each messages as msg (msg.id)}
        <MessageBubble
          role={msg.role}
          content={msg.content}
          threadId={activeThreadId}
          attachmentsJson={msg.attachmentsJson}
          reasoning={msg.reasoningContent}
          toolCalls={parseStoredToolCalls(msg.toolCallsJson, msg.toolResultsJson)}
          usageJson={msg.usageJson}
          personaName={activePersona?.name || 'Kresna'}
          isLastAssistant={!isStreaming && msg.role === 'assistant' && msg.id === lastAssistantMsgId}
          {activeSymbol}
          {activeTimeframe}
          {onPreviewPlan}
          {onOpenPineDraft}
          onRegenerate={handleRegenerateLast}
        />
      {/each}

      {#if isStreaming}
        <MessageBubble
          role="assistant"
          content={streamText}
          reasoning={streamReasoning || null}
          toolCalls={streamTools}
          personaName={activePersona?.name || 'Kresna'}
          isStreaming={true}
          {activeSymbol}
          {activeTimeframe}
        />
      {/if}

      {#if pendingBatch}
        <MutationConfirmCard batch={pendingBatch} onResolve={handleResolveBatch} />
      {/if}
    {/if}

    {#if compactedNotice}
      <div class="compact-notice">
        <Info size={11} />
        <span>{compactedNotice}</span>
      </div>
    {/if}

    {#if exportNotice}
      <div class="compact-notice">
        <Check size={11} />
        <span>{exportNotice}</span>
      </div>
    {/if}

    {#if streamError}
      <div class="error-banner" role="alert">
        <span class="error-text">{streamError}</span>
        {#if lastFailedPrompt}
          <button
            type="button"
            class="retry-btn"
            onclick={() => handleSend(lastFailedPrompt!)}
          >
            <RotateCcw size={11} />
            <span>{$tr('Coba maneh', 'Coba lagi', 'Retry')}</span>
          </button>
        {/if}
      </div>
    {/if}
  </div>

  <footer class="rembug-composer">
    {#if filteredSlashCommands.length > 0}
      <SlashCommandMenu
        commands={filteredSlashCommands}
        selectedIndex={slashMenuIndex}
        onSelect={applySlashCommand}
      />
    {/if}

    {#if softHint}
      <div class="soft-hint">
        <Info size={11} />
        <span>{softHint}</span>
      </div>
    {/if}

    <AttachmentStrip
      {attachments}
      supportsVision={Boolean(activeProfile?.supportsVision)}
      onRemove={(idx) => (attachments = attachments.filter((_, i) => i !== idx))}
    />

    <div class="composer-top">
      <ContextPill
        summary={contextSummary}
        enabled={includeAutoContext}
        onToggle={() => (includeAutoContext = !includeAutoContext)}
      />
      <div class="composer-right">
        {#if activeProfile}
          <div class="ctx-meter-wrap">
            <button
              type="button"
              class="ctx-pill mono-nums"
              class:warn={contextHighWarning}
              onclick={() => (showTokenPopover = !showTokenPopover)}
              title={$tr('Estimasi konteks aktif / kapasitas model', 'Estimasi konteks aktif / kapasitas model', 'Estimated active context / model window')}
            >
              ~{formatTokenCount(estimatedContextTokens)} / {formatTokenCount(activeContextWindow)}
            </button>
            {#if showTokenPopover}
              <div class="ctx-popover mono-nums">
                <div class="ctx-pop-row">
                  <span>{$tr('Input total', 'Input total', 'Total input')}</span>
                  <span>{formatTokenCount(threadUsageSummary.promptTokens)}</span>
                </div>
                <div class="ctx-pop-row">
                  <span>{$tr('Output total', 'Output total', 'Total output')}</span>
                  <span>{formatTokenCount(threadUsageSummary.completionTokens)}</span>
                </div>
                {#if threadUsageSummary.cachedTokens > 0}
                  <div class="ctx-pop-row cached">
                    <span>Cache hit</span>
                    <span>{formatTokenCount(threadUsageSummary.cachedTokens)} ({threadUsageSummary.cacheHitPercent}%)</span>
                  </div>
                {/if}
                <div class="ctx-pop-row">
                  <span>Tool schema</span>
                  <span>~{formatTokenCount(toolSchemaTokens)}</span>
                </div>
              </div>
            {/if}
          </div>
        {/if}
        <div class="attach-btns">
          <button
            type="button"
            class="mini-tool-btn"
            onclick={handleAttachChartSnapshot}
            disabled={isStreaming}
            title={$tr('Lampirkan snapshot chart (clean)', 'Lampirkan snapshot chart (clean)', 'Attach clean chart snapshot')}
          >
            <Camera size={12} />
          </button>
          <button
            type="button"
            class="mini-tool-btn"
            onclick={() => fileInputEl?.click()}
            disabled={isStreaming}
            title={$tr('Unggah gambar', 'Unggah gambar', 'Upload image')}
          >
            <Paperclip size={12} />
          </button>
          <input
            bind:this={fileInputEl}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            hidden
            onchange={handleFileChange}
          />
        </div>
      </div>
    </div>

    <div class="composer-row">
      <textarea
        class="composer-input"
        rows="2"
        bind:value={draftInput}
        onkeydown={handleKeydown}
        onpaste={handlePaste}
        disabled={profiles.length === 0 || isStreaming}
        placeholder={profiles.length === 0
          ? $t('rembug.setupFirstPlaceholder')
          : $t('rembug.inputPlaceholder')}
      ></textarea>

      {#if isStreaming}
        <button
          type="button"
          class="send-btn stop"
          onclick={handleStop}
          aria-label={$tr('Mandeg', 'Hentikan', 'Stop')}
          title={$tr('Mandeg', 'Hentikan', 'Stop')}
        >
          <Square size={14} />
        </button>
      {:else}
        <button
          type="button"
          class="send-btn"
          disabled={profiles.length === 0 || (draftInput.trim().length === 0 && attachments.length === 0)}
          onclick={() => handleSend()}
          aria-label={$tr('Kirim', 'Kirim', 'Send')}
          title={$tr('Kirim (Enter)', 'Kirim (Enter)', 'Send (Enter)')}
        >
          <Send size={14} />
        </button>
      {/if}
    </div>
  </footer>
</section>

<style>
  .rembug-tab {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-container);
    color: var(--text-main);
    font-family: var(--font-ui);
    overflow: hidden;
  }

  .rembug-header {
    height: 36px;
    padding: 0 10px;
    background: var(--bg-panel);
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
  }

  .title-group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .brand-title {
    font-size: 12.5px;
    font-weight: 700;
    letter-spacing: 0.01em;
  }

  .mode-select {
    height: 20px;
    padding: 0 4px;
    border: none;
    border-radius: 4px;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-family: var(--font-code);
    font-size: 9.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .mode-select.ask {
    color: var(--brand-cyan);
  }
  .mode-select.auto {
    color: var(--brand-primary);
  }
  .mode-select:focus-visible {
    outline: 1.5px solid var(--border-focus);
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 3px;
  }

  .h-btn {
    width: 26px;
    height: 26px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-muted);
    cursor: pointer;
  }
  .h-btn:hover,
  .h-btn.active {
    background: var(--bg-elevated);
    color: var(--text-main);
  }
  .h-btn:focus-visible {
    outline: 1.5px solid var(--border-focus);
  }

  .switcher-bar {
    display: flex;
    gap: 5px;
    padding: 6px 8px;
    background: var(--bg-panel);
    flex-shrink: 0;
  }

  .compact-select {
    flex: 1;
    min-width: 0;
    height: 26px;
    padding: 0 6px;
    background: var(--bg-surface);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-main);
    font-size: 11px;
    font-family: var(--font-ui);
    cursor: pointer;
  }
  .compact-select:focus-visible {
    outline: 1.5px solid var(--border-focus);
  }

  .persona-select {
    flex: 0 0 96px;
    color: var(--brand-cyan);
    font-weight: 600;
  }

  .rembug-feed {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .empty-state {
    margin: auto 0;
    padding: 20px 14px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .empty-glyph {
    font-size: 18px;
    color: var(--brand-primary);
    opacity: 0.85;
  }

  .empty-title {
    margin: 0;
    font-size: 13.5px;
    font-weight: 700;
    color: var(--text-main);
  }

  .empty-desc {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text-muted);
    max-width: 260px;
  }

  .empty-tip {
    margin: 2px 0 0;
    font-family: var(--font-code);
    font-size: 10px;
    color: var(--brand-cyan);
    opacity: 0.9;
  }

  .setup-btn {
    margin-top: 4px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: var(--brand-primary);
    color: var(--on-brand-primary, #0f0f0f);
    font-size: 11.5px;
    font-weight: 700;
    cursor: pointer;
  }

  .soft-hint {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 7px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-cyan) 12%, var(--bg-elevated));
    font-size: 10px;
    color: var(--text-main);
  }

  .compact-notice {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--brand-primary) 12%, var(--bg-elevated));
    font-size: 10.5px;
    color: var(--text-main);
  }

  .composer-right {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .ctx-meter-wrap {
    position: relative;
  }

  .ctx-pill {
    border: none;
    background: var(--bg-elevated);
    color: var(--text-muted);
    font-size: 9.5px;
    padding: 2px 6px;
    border-radius: 4px;
    cursor: pointer;
  }
  .ctx-pill.warn {
    background: color-mix(in srgb, var(--warning-color, #d99b26) 20%, var(--bg-elevated));
    color: var(--warning-color, #d99b26);
  }

  .ctx-popover {
    position: absolute;
    right: 0;
    bottom: calc(100% + 6px);
    min-width: 170px;
    padding: 7px 9px;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-elevated);
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.28);
    display: flex;
    flex-direction: column;
    gap: 3px;
    z-index: 20;
    font-size: 10px;
    color: var(--text-main);
  }

  .ctx-pop-row {
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }
  .ctx-pop-row.cached {
    color: var(--bull-color);
  }

  .error-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 9px;
    border-radius: var(--radius-sm, 5px);
    background: color-mix(in srgb, var(--bear-color) 14%, var(--bg-elevated));
    box-shadow: inset 2.5px 0 0 var(--bear-color);
    font-size: 11px;
    color: var(--text-main);
  }

  .error-text {
    word-break: break-word;
  }

  .retry-btn {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 7px;
    border: none;
    border-radius: 4px;
    background: var(--bg-surface);
    color: var(--text-main);
    font-size: 10.5px;
    cursor: pointer;
  }

  .rembug-composer {
    padding: 8px;
    background: var(--bg-panel);
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex-shrink: 0;
  }

  .composer-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }

  .attach-btns {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
  }

  .mini-tool-btn {
    width: 24px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: 4px;
    background: var(--bg-surface);
    color: var(--text-muted);
    cursor: pointer;
  }
  .mini-tool-btn:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }
  .mini-tool-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .composer-row {
    display: flex;
    align-items: flex-end;
    gap: 6px;
  }

  .composer-input {
    flex: 1;
    min-width: 0;
    resize: none;
    background: var(--bg-surface);
    border: none;
    border-radius: var(--radius-md, 6px);
    padding: 7px 9px;
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: 12px;
    line-height: 1.4;
  }
  .composer-input:focus {
    outline: 1.5px solid var(--border-focus);
  }
  .composer-input:disabled {
    opacity: 0.6;
  }

  .send-btn {
    width: 34px;
    height: 34px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    border-radius: var(--radius-md, 6px);
    background: var(--brand-primary);
    color: var(--on-brand-primary, #0f0f0f);
    cursor: pointer;
  }
  .send-btn:disabled {
    background: var(--bg-elevated);
    color: var(--text-muted);
    cursor: not-allowed;
  }
  .send-btn.stop {
    background: var(--bear-color);
    color: var(--on-bear-color, #0f0f0f);
  }
  .send-btn:focus-visible {
    outline: 1.5px solid var(--border-focus);
    outline-offset: 1px;
  }
</style>
