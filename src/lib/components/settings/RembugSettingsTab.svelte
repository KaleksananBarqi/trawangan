<script lang="ts">
  import { onMount } from 'svelte';
  import {
    Plus,
    Trash2,
    RefreshCw,
    CheckCircle2,
    AlertTriangle,
    Copy,
    Save,
    Server,
    Sparkles,
    Terminal,
  } from '@lucide/svelte';
  import {
    classifyEndpoint,
    deleteAiCommand,
    deleteAiPersona,
    deleteAiProfile,
    estimateToolsetTokens,
    fetchAiModels,
    formatTokenCount,
    getDefaultRembugMutationMode,
    getProviderPresets,
    listAiCommands,
    listAiPersonas,
    listAiProfiles,
    saveAiCommand,
    saveAiPersona,
    saveAiProfile,
    setDefaultRembugMutationMode,
    testAiProfile,
    type AiProfilePublic,
    type AiProtocol,
    type AiToolsetProfile,
    type EndpointCheckResult,
    type ProviderPreset,
    type RembugPersonaView,
    type RembugSlashCommandView,
    type ToolsetTokenEstimate,
  } from '../../services/aiChatService';
  import { currentLanguage, tr } from '../../i18n';

  let subTab = $state<'profiles' | 'personas' | 'commands'>('profiles');

  let presets = $state<ProviderPreset[]>([]);
  let profiles = $state<AiProfilePublic[]>([]);
  let personas = $state<RembugPersonaView[]>([]);
  let slashCommands = $state<RembugSlashCommandView[]>([]);
  let globalDefaultMutationMode = $state<'read_only' | 'ask'>('ask');

  // State editor profil
  let editingProfileId = $state<string | null>(null);
  let formName = $state('');
  let formProtocol = $state<AiProtocol>('openai_compat');
  let formBaseUrl = $state('http://127.0.0.1:11434/v1');
  let formModel = $state('qwen2.5:7b');
  let formApiKey = $state('');
  let formApiKeyTouched = $state(false);
  let formAllowInsecureHttp = $state(false);
  let formSupportsTools = $state(true);
  let formSupportsVision = $state(false);
  let formToolset = $state<AiToolsetProfile>('core_read_only');
  let formContextWindow = $state<number>(16384);
  let formIsDefault = $state(false);
  let endpointCheck = $state<EndpointCheckResult | null>(null);
  let toolsetEstimate = $state<ToolsetTokenEstimate | null>(null);

  $effect(() => {
    const profile = formToolset;
    const cw = Math.max(512, Number(formContextWindow) || 16384);
    const supports = formSupportsTools;
    void estimateToolsetTokens({
      toolsetProfile: profile,
      mutationMode: globalDefaultMutationMode,
      contextWindow: cw,
      supportsTools: supports,
    })
      .then((res) => {
        toolsetEstimate = res;
      })
      .catch(() => {
        toolsetEstimate = null;
      });
  });

  let discoveredModels = $state<string[]>([]);
  let statusMsg = $state<{ kind: 'ok' | 'err'; text: string } | null>(null);
  let isBusy = $state(false);

  // State editor custom persona
  let editingPersonaId = $state<string | null>(null);
  let pName = $state('');
  let pDesc = $state('');
  let pPrompt = $state('');
  let pForkedFrom = $state<string | null>(null);

  // State editor custom slash command
  let editingCmdId = $state<string | null>(null);
  let cSlug = $state('');
  let cName = $state('');
  let cDesc = $state('');
  let cTemplate = $state('');
  let cForkedFrom = $state<string | null>(null);

  async function loadAll() {
    globalDefaultMutationMode = getDefaultRembugMutationMode();
    try {
      const [pr, list, pers, cmds] = await Promise.all([
        getProviderPresets(),
        listAiProfiles(),
        listAiPersonas($currentLanguage),
        listAiCommands($currentLanguage),
      ]);
      presets = pr;
      profiles = list;
      personas = pers;
      slashCommands = cmds;
      await refreshEndpointSecurity();
    } catch (err) {
      statusMsg = { kind: 'err', text: String(err) };
    }
  }

  function updateGlobalDefaultMutationMode(mode: 'read_only' | 'ask') {
    globalDefaultMutationMode = mode;
    void setDefaultRembugMutationMode(mode);
  }

  onMount(() => {
    void loadAll();
  });

  async function refreshEndpointSecurity() {
    if (!formBaseUrl.trim()) {
      endpointCheck = null;
      return;
    }
    try {
      endpointCheck = await classifyEndpoint(formBaseUrl);
    } catch {
      endpointCheck = null;
    }
  }

  function applyPreset(preset: ProviderPreset) {
    editingProfileId = null;
    formName = preset.label;
    formProtocol = preset.protocol;
    formBaseUrl = preset.baseUrl;
    formModel = preset.defaultModel;
    formApiKey = '';
    formApiKeyTouched = true;
    formAllowInsecureHttp = false;
    formSupportsTools = true;
    formToolset = preset.defaultToolset;
    formContextWindow = preset.defaultContextWindow || (preset.isLocal ? 16384 : 128000);
    formIsDefault = profiles.length === 0;
    discoveredModels = [];
    statusMsg = null;
    void refreshEndpointSecurity();
  }

  function editProfile(p: AiProfilePublic) {
    editingProfileId = p.id;
    formName = p.name;
    formProtocol = p.protocol;
    formBaseUrl = p.baseUrl;
    formModel = p.model;
    formApiKey = '';
    formApiKeyTouched = false;
    formAllowInsecureHttp = p.allowInsecureHttp;
    formSupportsTools = p.supportsTools;
    formSupportsVision = p.supportsVision;
    formToolset = p.toolsetProfile;
    formContextWindow = p.contextWindow ?? 16384;
    formIsDefault = p.isDefault;
    discoveredModels = [];
    statusMsg = null;
    void refreshEndpointSecurity();
  }

  function resetProfileForm() {
    editingProfileId = null;
    formName = '';
    formProtocol = 'openai_compat';
    formBaseUrl = 'http://127.0.0.1:11434/v1';
    formModel = '';
    formApiKey = '';
    formApiKeyTouched = true;
    formAllowInsecureHttp = false;
    formSupportsTools = true;
    formSupportsVision = false;
    formToolset = 'core_read_only';
    formContextWindow = 16384;
    formIsDefault = profiles.length === 0;
    discoveredModels = [];
    statusMsg = null;
    void refreshEndpointSecurity();
  }

  async function handleFetchModels() {
    isBusy = true;
    statusMsg = null;
    try {
      const list = await fetchAiModels({
        profileId: editingProfileId,
        protocol: formProtocol,
        baseUrl: formBaseUrl,
        apiKey: formApiKeyTouched ? formApiKey : null,
        allowInsecureHttp: formAllowInsecureHttp,
      });
      discoveredModels = list;
      if (list.length > 0 && !formModel.trim()) {
        formModel = list[0];
      }
      statusMsg = {
        kind: 'ok',
        text: $tr(
          `${list.length} model ditemokna.`,
          `${list.length} model ditemukan.`,
          `${list.length} models discovered.`
        ),
      };
    } catch (err) {
      statusMsg = { kind: 'err', text: String(err) };
    } finally {
      isBusy = false;
    }
  }

  async function handleTestConnection() {
    isBusy = true;
    statusMsg = null;
    try {
      const msg = await testAiProfile({
        profileId: editingProfileId,
        protocol: formProtocol,
        baseUrl: formBaseUrl,
        model: formModel,
        apiKey: formApiKeyTouched ? formApiKey : null,
        allowInsecureHttp: formAllowInsecureHttp,
      });
      statusMsg = { kind: 'ok', text: msg };
    } catch (err) {
      statusMsg = { kind: 'err', text: String(err) };
    } finally {
      isBusy = false;
    }
  }

  async function handleSaveProfile() {
    isBusy = true;
    statusMsg = null;
    try {
      const saved = await saveAiProfile({
        id: editingProfileId,
        name: formName,
        protocol: formProtocol,
        baseUrl: formBaseUrl,
        model: formModel,
        apiKey: formApiKeyTouched ? formApiKey : null,
        allowInsecureHttp: formAllowInsecureHttp,
        supportsTools: formSupportsTools,
        supportsVision: formSupportsVision,
        toolsetProfile: formToolset,
        contextWindow: Math.max(512, Number(formContextWindow) || 16384),
        isDefault: formIsDefault,
      });
      profiles = await listAiProfiles();
      editingProfileId = saved.id;
      formApiKey = '';
      formApiKeyTouched = false;
      statusMsg = {
        kind: 'ok',
        text: $tr('Profil kesimpen aman.', 'Profil tersimpan aman.', 'Profile saved securely.'),
      };
    } catch (err) {
      statusMsg = { kind: 'err', text: String(err) };
    } finally {
      isBusy = false;
    }
  }

  async function handleDeleteProfile(id: string) {
    await deleteAiProfile(id);
    profiles = await listAiProfiles();
    if (editingProfileId === id) resetProfileForm();
  }

  // Personas CRUD
  function forkPersona(p: RembugPersonaView) {
    editingPersonaId = null;
    pName = `${p.name} Custom`;
    pDesc = p.description;
    pPrompt = p.systemPrompt;
    pForkedFrom = p.id;
    statusMsg = null;
  }

  function editCustomPersona(p: RembugPersonaView) {
    editingPersonaId = p.id;
    pName = p.name;
    pDesc = p.description;
    pPrompt = p.systemPrompt;
    pForkedFrom = p.forkedFrom;
    statusMsg = null;
  }

  function resetPersonaForm() {
    editingPersonaId = null;
    pName = '';
    pDesc = '';
    pPrompt = '';
    pForkedFrom = null;
  }

  async function handleSavePersona() {
    statusMsg = null;
    try {
      await saveAiPersona({
        id: editingPersonaId,
        name: pName,
        description: pDesc,
        systemPrompt: pPrompt,
        forkedFrom: pForkedFrom,
      });
      personas = await listAiPersonas($currentLanguage);
      resetPersonaForm();
      statusMsg = {
        kind: 'ok',
        text: $tr('Persona kesimpen.', 'Persona tersimpan.', 'Persona saved.'),
      };
    } catch (err) {
      statusMsg = { kind: 'err', text: String(err) };
    }
  }

  async function handleDeletePersona(id: string) {
    await deleteAiPersona(id);
    personas = await listAiPersonas($currentLanguage);
    if (editingPersonaId === id) resetPersonaForm();
  }

  // Slash Commands CRUD
  function forkCommand(cmd: RembugSlashCommandView) {
    editingCmdId = null;
    cSlug = `${cmd.slug}-custom`;
    cName = `/${cmd.slug}-custom`;
    cDesc = cmd.description;
    cTemplate = cmd.template;
    cForkedFrom = cmd.slug;
    statusMsg = null;
  }

  function editCustomCommand(cmd: RembugSlashCommandView) {
    editingCmdId = cmd.id;
    cSlug = cmd.slug;
    cName = cmd.name;
    cDesc = cmd.description;
    cTemplate = cmd.template;
    cForkedFrom = cmd.forkedFrom;
    statusMsg = null;
  }

  function resetCommandForm() {
    editingCmdId = null;
    cSlug = '';
    cName = '';
    cDesc = '';
    cTemplate = '';
    cForkedFrom = null;
  }

  async function handleSaveCommand() {
    statusMsg = null;
    try {
      await saveAiCommand({
        id: editingCmdId,
        slug: cSlug,
        name: cName || `/${cSlug}`,
        description: cDesc,
        template: cTemplate,
        forkedFrom: cForkedFrom,
      });
      slashCommands = await listAiCommands($currentLanguage);
      resetCommandForm();
      statusMsg = {
        kind: 'ok',
        text: $tr('Slash command kesimpen.', 'Slash command tersimpan.', 'Slash command saved.'),
      };
    } catch (err) {
      statusMsg = { kind: 'err', text: String(err) };
    }
  }

  async function handleDeleteCommand(id: string) {
    await deleteAiCommand(id);
    slashCommands = await listAiCommands($currentLanguage);
    if (editingCmdId === id) resetCommandForm();
  }
</script>

<div class="rembug-settings">
  <div class="section-head">
    <div>
      <h3 class="section-title">Rembug (BYOM / BYOK)</h3>
      <p class="section-desc">
        {$tr(
          'Sambungna langsung nang Ollama, LM Studio, utawa API cloud pilihanmu. API key dienkripsi lokal ChaCha20-Poly1305.',
          'Hubungkan langsung ke Ollama, LM Studio, atau API cloud pilihanmu. API key dienkripsi lokal ChaCha20-Poly1305.',
          'Connect directly to Ollama, LM Studio, or your preferred cloud API. API keys are encrypted locally with ChaCha20-Poly1305.'
        )}
      </p>
    </div>
    <span class="ro-pill">FASE 3</span>
  </div>

  <div class="subtab-bar">
    <button
      type="button"
      class="subtab-btn"
      class:active={subTab === 'profiles'}
      onclick={() => (subTab = 'profiles')}
    >
      <Server size={13} />
      <span>{$tr('Profil LLM', 'Profil LLM', 'LLM Profiles')} ({profiles.length})</span>
    </button>
    <button
      type="button"
      class="subtab-btn"
      class:active={subTab === 'personas'}
      onclick={() => (subTab = 'personas')}
    >
      <Sparkles size={13} />
      <span>{$tr('Persona', 'Persona', 'Personas')} ({personas.length})</span>
    </button>
    <button
      type="button"
      class="subtab-btn"
      class:active={subTab === 'commands'}
      onclick={() => (subTab = 'commands')}
    >
      <Terminal size={13} />
      <span>Commands ({slashCommands.length})</span>
    </button>
  </div>

  <div class="default-mode-bar">
    <span class="dm-label">{$tr('Mode Mutasi Default (Thread Anyar)', 'Mode Mutasi Default (Thread Baru)', 'Default Mutation Mode (New Threads)')}</span>
    <select
      class="dm-select"
      value={globalDefaultMutationMode}
      onchange={(e) => updateGlobalDefaultMutationMode((e.currentTarget as HTMLSelectElement).value as 'read_only' | 'ask')}
    >
      <option value="ask">Ask Before Mutate (Default)</option>
      <option value="read_only">Read-Only</option>
    </select>
  </div>

  {#if statusMsg}
    <div class="status-bar" class:err={statusMsg.kind === 'err'}>
      {#if statusMsg.kind === 'ok'}
        <CheckCircle2 size={13} />
      {:else}
        <AlertTriangle size={13} />
      {/if}
      <span>{statusMsg.text}</span>
    </div>
  {/if}

  {#if subTab === 'profiles'}
    <!-- Preset 1-klik -->
    <div class="preset-strip">
      {#each presets as preset (preset.id)}
        <button type="button" class="preset-chip" onclick={() => applyPreset(preset)}>
          <span>{preset.label}</span>
          {#if preset.isLocal}
            <span class="local-tag">LOCAL</span>
          {/if}
        </button>
      {/each}
    </div>

    <div class="split-grid">
      <!-- Daftar profil tersimpan -->
      <div class="list-col">
        <div class="col-head">
          <span>{$tr('Tersimpan', 'Tersimpan', 'Saved')}</span>
          <button type="button" class="tiny-btn" onclick={resetProfileForm}>
            <Plus size={12} /> {$tr('Anyar', 'Baru', 'New')}
          </button>
        </div>

        {#if profiles.length === 0}
          <div class="empty-hint">
            {$tr('Pilih preset nang ndhuwur gawe miwiti.', 'Pilih preset di atas untuk mulai.', 'Pick a preset above to get started.')}
          </div>
        {:else}
          {#each profiles as prof (prof.id)}
            <div class="list-item" class:selected={editingProfileId === prof.id}>
              <button type="button" class="list-item-btn" onclick={() => editProfile(prof)}>
                <div class="li-title">
                  <span>{prof.name}</span>
                  {#if prof.isDefault}
                    <span class="def-badge">DEFAULT</span>
                  {/if}
                </div>
                <div class="li-meta mono-nums">{prof.protocol} · {prof.model}</div>
              </button>
              <button
                type="button"
                class="del-btn"
                onclick={() => handleDeleteProfile(prof.id)}
                aria-label="Hapus profil"
              >
                <Trash2 size={12} />
              </button>
            </div>
          {/each}
        {/if}
      </div>

      <!-- Form profil -->
      <div class="form-col">
        <label class="field">
          <span>{$tr('Jeneng Profil', 'Nama Profil', 'Profile Name')}</span>
          <input type="text" bind:value={formName} placeholder="Ollama Local" />
        </label>

        <div class="field-row">
          <label class="field">
            <span>Protokol</span>
            <select bind:value={formProtocol}>
              <option value="openai_compat">OpenAI-Compatible</option>
              <option value="anthropic">Anthropic Messages</option>
              <option value="gemini">Google Gemini Native</option>
            </select>
          </label>

          <label class="field">
            <span>Toolset Default</span>
            <select bind:value={formToolset}>
              <option value="core_read_only">Core Read-Only (8 + 5 inti)</option>
              <option value="full_read_only">Full Read-Only (16 + 11)</option>
              <option value="no_tools">No Tools (Context only)</option>
            </select>
          </label>
        </div>

        <div class="field-row">
          <label class="field">
            <span>Context Window (token)</span>
            <input
              type="number"
              class="mono-nums"
              min="512"
              step="1024"
              bind:value={formContextWindow}
            />
          </label>

          <div class="toolset-preview">
            <span class="tp-label">{$tr('Beban Toolset Aktif', 'Beban Toolset Aktif', 'Active Toolset Footprint')}</span>
            {#if toolsetEstimate}
              <div class="tp-value mono-nums">
                <span>{toolsetEstimate.toolCount} tool · ~{formatTokenCount(toolsetEstimate.estimatedTokens)} tok</span>
                {#if toolsetEstimate.isCompact}
                  <span class="def-badge">COMPACT</span>
                {/if}
              </div>
            {:else}
              <span class="tp-value mono-nums">-</span>
            {/if}
          </div>
        </div>

        <label class="field">
          <span class="label-inline">
            <span>Base URL</span>
            {#if endpointCheck?.isLocal}
              <span class="local-tag">LOCAL</span>
            {/if}
          </span>
          <input
            type="text"
            class="mono-nums"
            bind:value={formBaseUrl}
            onblur={refreshEndpointSecurity}
            placeholder="http://127.0.0.1:11434/v1"
          />
        </label>

        {#if endpointCheck?.requiresInsecureAck}
          <label class="warn-box">
            <input type="checkbox" bind:checked={formAllowInsecureHttp} />
            <span>
              {$tr(
                'Peringatan: host publik iki nganggo http:// tanpa TLS. API key iso kewaca nang jaringan. Centang mung yen paham risikone.',
                'Peringatan: host publik ini memakai http:// tanpa TLS. API key dapat terbaca di jaringan. Centang hanya jika kamu paham risikonya.',
                'Warning: this public host uses http:// without TLS. API keys may be exposed in transit. Check only if you accept the risk.'
              )}
            </span>
          </label>
        {/if}

        <label class="field">
          <span class="label-inline">
            <span>Model ID</span>
            <button type="button" class="tiny-btn" onclick={handleFetchModels} disabled={isBusy}>
              <RefreshCw size={11} />
              <span>{$tr('Golek Model', 'Ambil Daftar', 'Fetch Models')}</span>
            </button>
          </span>
          <input
            type="text"
            class="mono-nums"
            list="rembug-model-options"
            bind:value={formModel}
            placeholder="qwen2.5:7b / gpt-4.1 / claude-sonnet-4"
          />
          <datalist id="rembug-model-options">
            {#each discoveredModels as m}
              <option value={m}></option>
            {/each}
          </datalist>
        </label>

        <label class="field">
          <span>
            API Key
            {#if editingProfileId && !formApiKeyTouched}
              <em class="muted-note">
                ({profiles.find((p) => p.id === editingProfileId)?.apiKeyHint || $tr('kosong', 'kosong', 'empty')})
              </em>
            {/if}
          </span>
          <input
            type="password"
            class="mono-nums"
            bind:value={formApiKey}
            oninput={() => (formApiKeyTouched = true)}
            placeholder={$tr('Kosongno gawe Ollama/LM Studio lokal', 'Kosongkan untuk Ollama/LM Studio lokal', 'Leave blank for local Ollama/LM Studio')}
          />
        </label>

        <div class="checks-row">
          <label class="chk"><input type="checkbox" bind:checked={formSupportsTools} /> Supports Tool Calling</label>
          <label class="chk"><input type="checkbox" bind:checked={formSupportsVision} /> Supports Vision</label>
          <label class="chk"><input type="checkbox" bind:checked={formIsDefault} /> Default</label>
        </div>

        <div class="form-actions">
          <button type="button" class="sec-btn" onclick={handleTestConnection} disabled={isBusy}>
            {$tr('Tes Koneksi', 'Test Koneksi', 'Test Connection')}
          </button>
          <button type="button" class="pri-btn" onclick={handleSaveProfile} disabled={isBusy}>
            <Save size={13} />
            <span>{$tr('Simpen Profil', 'Simpan Profil', 'Save Profile')}</span>
          </button>
        </div>
      </div>
    </div>
  {:else if subTab === 'personas'}
    <div class="split-grid">
      <div class="list-col">
        <div class="col-head">
          <span>{$tr('Daftar Persona', 'Daftar Persona', 'Persona Catalog')}</span>
          <button type="button" class="tiny-btn" onclick={resetPersonaForm}>
            <Plus size={12} /> {$tr('Anyar', 'Baru', 'New')}
          </button>
        </div>

        {#each personas as pers (pers.id)}
          <div class="list-item" class:selected={editingPersonaId === pers.id}>
            <button
              type="button"
              class="list-item-btn"
              onclick={() => (pers.isBuiltin ? forkPersona(pers) : editCustomPersona(pers))}
            >
              <div class="li-title">
                <span>{pers.name}</span>
                {#if pers.isBuiltin}
                  <span class="def-badge">BUILT-IN</span>
                {/if}
              </div>
              <div class="li-meta">{pers.description}</div>
            </button>
            {#if pers.isBuiltin}
              <button
                type="button"
                class="del-btn"
                onclick={() => forkPersona(pers)}
                title={$tr('Duplikasi / Fork', 'Duplikasi / Fork', 'Fork persona')}
              >
                <Copy size={12} />
              </button>
            {:else}
              <button
                type="button"
                class="del-btn"
                onclick={() => handleDeletePersona(pers.id)}
                title={$tr('Busek', 'Hapus', 'Delete')}
              >
                <Trash2 size={12} />
              </button>
            {/if}
          </div>
        {/each}
      </div>

      <div class="form-col">
        <label class="field">
          <span>{$tr('Jeneng Persona', 'Nama Persona', 'Persona Name')}</span>
          <input type="text" bind:value={pName} placeholder="SMC Fokus" />
        </label>
        <label class="field">
          <span>{$tr('Deskripsi Singkat', 'Deskripsi Singkat', 'Short Description')}</span>
          <input type="text" bind:value={pDesc} placeholder="Fokus struktur & likuiditas" />
        </label>
        <label class="field">
          <span>System Prompt</span>
          <textarea rows="6" bind:value={pPrompt} placeholder="Instruksi karakter & lensa analitis..."></textarea>
        </label>
        <div class="form-actions">
          <button type="button" class="pri-btn" onclick={handleSavePersona}>
            <Save size={13} />
            <span>{$tr('Simpen Persona', 'Simpan Persona', 'Save Persona')}</span>
          </button>
        </div>
      </div>
    </div>
  {:else}
    <div class="split-grid">
      <div class="list-col">
        <div class="col-head">
          <span>{$tr('Slash Commands', 'Slash Commands', 'Slash Commands')}</span>
          <button type="button" class="tiny-btn" onclick={resetCommandForm}>
            <Plus size={12} /> {$tr('Anyar', 'Baru', 'New')}
          </button>
        </div>

        {#each slashCommands as cmd (cmd.id)}
          <div class="list-item" class:selected={editingCmdId === cmd.id}>
            <button
              type="button"
              class="list-item-btn"
              onclick={() => (cmd.isBuiltin ? forkCommand(cmd) : editCustomCommand(cmd))}
            >
              <div class="li-title">
                <span class="mono-nums">{cmd.name}</span>
                {#if cmd.isBuiltin}
                  <span class="def-badge">BUILT-IN</span>
                {/if}
              </div>
              <div class="li-meta">{cmd.description}</div>
            </button>
            {#if cmd.isBuiltin}
              <button
                type="button"
                class="del-btn"
                onclick={() => forkCommand(cmd)}
                title={$tr('Duplikasi / Fork', 'Duplikasi / Fork', 'Fork command')}
              >
                <Copy size={12} />
              </button>
            {:else}
              <button
                type="button"
                class="del-btn"
                onclick={() => handleDeleteCommand(cmd.id)}
                title={$tr('Busek', 'Hapus', 'Delete')}
              >
                <Trash2 size={12} />
              </button>
            {/if}
          </div>
        {/each}
      </div>

      <div class="form-col">
        <div class="field-row">
          <label class="field">
            <span>Slug (tanpa /)</span>
            <input type="text" class="mono-nums" bind:value={cSlug} placeholder="smc-scalp" />
          </label>
          <label class="field">
            <span>{$tr('Label', 'Label', 'Label')}</span>
            <input type="text" bind:value={cName} placeholder="/smc-scalp" />
          </label>
        </div>
        <label class="field">
          <span>{$tr('Deskripsi Singkat', 'Deskripsi Singkat', 'Short Description')}</span>
          <input type="text" bind:value={cDesc} placeholder="Fokus setup scalp SMC" />
        </label>
        <label class="field">
          <span>Template Prompt (gunakna {'{{input}}'} gawe argumen tambahan)</span>
          <textarea rows="6" bind:value={cTemplate} placeholder="Baca OHLCV 15m dan cek likuiditas. Catatan: {'{{input}}'}"></textarea>
        </label>
        <div class="form-actions">
          <button type="button" class="pri-btn" onclick={handleSaveCommand}>
            <Save size={13} />
            <span>{$tr('Simpen Command', 'Simpan Command', 'Save Command')}</span>
          </button>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .rembug-settings {
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: var(--text-main);
    font-family: var(--font-ui);
  }

  .section-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .section-title {
    margin: 0 0 3px;
    font-size: 14px;
    font-weight: 700;
  }

  .section-desc {
    margin: 0;
    font-size: 11.5px;
    color: var(--text-muted);
    line-height: 1.45;
  }

  .ro-pill {
    flex-shrink: 0;
    padding: 3px 7px;
    border-radius: 4px;
    background: var(--bg-elevated);
    color: var(--brand-cyan);
    font-family: var(--font-code);
    font-size: 10px;
    font-weight: 700;
  }

  .subtab-bar {
    display: flex;
    gap: 6px;
  }

  .subtab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .subtab-btn.active {
    background: var(--bg-elevated);
    color: var(--text-main);
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
  }

  .status-bar {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 7px 10px;
    border-radius: var(--radius-sm, 5px);
    background: color-mix(in srgb, var(--bull-color) 14%, var(--bg-elevated));
    font-size: 11.5px;
  }
  .status-bar.err {
    background: color-mix(in srgb, var(--bear-color) 14%, var(--bg-elevated));
  }

  .preset-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .preset-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-panel);
    color: var(--text-main);
    font-size: 11px;
    cursor: pointer;
  }
  .preset-chip:hover {
    background: var(--bg-hover);
  }

  .local-tag {
    padding: 1px 4px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--bull-color) 18%, var(--bg-elevated));
    color: var(--bull-color);
    font-family: var(--font-code);
    font-size: 9px;
    font-weight: 700;
  }

  .split-grid {
    display: grid;
    grid-template-columns: 220px 1fr;
    gap: 12px;
    min-height: 280px;
  }

  .list-col {
    background: var(--bg-panel);
    border-radius: var(--radius-md, 6px);
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 360px;
    overflow-y: auto;
  }

  .col-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    font-weight: 700;
    color: var(--text-muted);
    padding-bottom: 4px;
  }

  .empty-hint {
    font-size: 11px;
    color: var(--text-muted);
    padding: 14px 4px;
    text-align: center;
  }

  .list-item {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 5px 6px;
    border-radius: var(--radius-sm, 5px);
    background: transparent;
  }
  .list-item:hover {
    background: var(--bg-hover);
  }
  .list-item.selected {
    background: var(--bg-elevated);
    box-shadow: inset 2.5px 0 0 var(--brand-cyan);
  }

  .list-item-btn {
    flex: 1;
    min-width: 0;
    border: none;
    background: transparent;
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    padding: 0;
  }

  .li-title {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .li-meta {
    font-size: 10px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .def-badge {
    font-family: var(--font-code);
    font-size: 8.5px;
    padding: 1px 4px;
    border-radius: 3px;
    background: var(--bg-surface);
    color: var(--brand-cyan);
  }

  .del-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 4px;
    border-radius: 4px;
    display: flex;
  }
  .del-btn:hover {
    color: var(--bear-color);
    background: var(--bg-surface);
  }

  .form-col {
    background: var(--bg-panel);
    border-radius: var(--radius-md, 6px);
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .field-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    color: var(--text-muted);
  }

  .label-inline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .field input,
  .field select,
  .field textarea {
    background: var(--bg-surface);
    border: none;
    border-radius: var(--radius-sm, 5px);
    padding: 6px 8px;
    color: var(--text-main);
    font-size: 12px;
    font-family: var(--font-ui);
  }
  .field textarea {
    resize: vertical;
  }
  .field input:focus,
  .field select:focus,
  .field textarea:focus {
    outline: 1.5px solid var(--border-focus);
  }

  .muted-note {
    font-style: normal;
    font-family: var(--font-code);
    font-size: 10px;
    color: var(--brand-cyan);
  }

  .warn-box {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 8px 10px;
    border-radius: var(--radius-sm, 5px);
    background: color-mix(in srgb, var(--bear-color) 16%, var(--bg-elevated));
    box-shadow: inset 2.5px 0 0 var(--bear-color);
    font-size: 11px;
    color: var(--text-main);
    line-height: 1.4;
  }

  .checks-row {
    display: flex;
    gap: 14px;
    font-size: 11.5px;
    color: var(--text-main);
  }

  .chk {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }

  .tiny-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border: none;
    border-radius: 4px;
    background: var(--bg-elevated);
    color: var(--text-main);
    font-size: 10.5px;
    cursor: pointer;
  }

  .sec-btn {
    padding: 6px 12px;
    border: none;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-elevated);
    color: var(--text-main);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .pri-btn {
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
  .pri-btn:disabled,
  .sec-btn:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .default-mode-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px;
    border-radius: var(--radius-sm, 5px);
    background: var(--bg-panel);
  }

  .dm-label {
    font-size: 11px;
    color: var(--text-muted);
  }

  .dm-select {
    background: var(--bg-surface);
    border: none;
    border-radius: 4px;
    padding: 4px 8px;
    color: var(--brand-cyan);
    font-family: var(--font-code);
    font-size: 11px;
    font-weight: 600;
  }

  .toolset-preview {
    background: var(--bg-surface);
    border-radius: var(--radius-sm, 5px);
    padding: 6px 8px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
  }

  .tp-label {
    font-size: 10px;
    color: var(--text-muted);
  }

  .tp-value {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    color: var(--text-main);
  }
</style>
