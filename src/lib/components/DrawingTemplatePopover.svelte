<script lang="ts">
  import { onMount } from 'svelte';
  import {
    Star,
    Check,
    Plus,
    Pencil,
    Trash2,
    RefreshCw,
    Type,
    X,
    LayoutTemplate,
  } from '@lucide/svelte';
  import type { DrawingTemplate } from '../types/market';
  import {
    drawingTemplateService,
    hasDrawingText,
    type DrawingLike,
  } from '../services/drawingTemplateService';
  import { tr } from '../i18n';

  interface Props {
    toolType: string;
    toolLabel?: string;
    drawing?: DrawingLike | null;
    mode?: 'manage' | 'pre_draw';
    onApplyTemplate?: (template: DrawingTemplate) => void;
    onSelectActiveTemplate?: (templateId: string | null) => void;
    onClose?: () => void;
  }

  let {
    toolType,
    toolLabel = '',
    drawing = null,
    mode = 'manage',
    onApplyTemplate,
    onSelectActiveTemplate,
    onClose,
  }: Props = $props();

  let templates = $state<DrawingTemplate[]>([]);
  let activeTemplateId = $state<string | null>(null);
  let hasExplicitActive = $state(false);

  // State form Save As
  let isSaveAsOpen = $state(false);
  let newTemplateName = $state('');
  let includeText = $state(false);
  let saveAsDefault = $state(false);
  let isSaving = $state(false);
  let feedbackMsg = $state<string | null>(null);

  // State Rename inline
  let renamingId = $state<string | null>(null);
  let renameDraft = $state('');

  // Sinkronkan state dari drawingTemplateService secara reaktif
  onMount(() => {
    void drawingTemplateService.hydrate();
    const unsub = drawingTemplateService.subscribe((snap) => {
      templates = snap.templatesByTool[toolType] ? [...snap.templatesByTool[toolType]] : [];
      hasExplicitActive = Object.prototype.hasOwnProperty.call(
        snap.activeTemplateByTool,
        toolType
      );
      activeTemplateId = drawingTemplateService.getActiveTemplateForTool(toolType)?.id ?? null;
    });
    return () => {
      unsub();
    };
  });

  // Perbarui daftar saat toolType berubah dari luar
  $effect(() => {
    const tt = toolType;
    templates = drawingTemplateService.getTemplatesForTool(tt);
    const snap = drawingTemplateService.getSnapshot();
    hasExplicitActive = Object.prototype.hasOwnProperty.call(snap.activeTemplateByTool, tt);
    activeTemplateId = drawingTemplateService.getActiveTemplateForTool(tt)?.id ?? null;
  });

  // Default checkbox "Sertakan teks label": sinkron hanya saat objek drawing yang dipilih berganti
  let lastSyncedDrawingId: string | null = null;
  $effect(() => {
    const id = drawing?.id ?? null;
    if (drawing && id !== lastSyncedDrawingId) {
      lastSyncedDrawingId = id;
      includeText = hasDrawingText(drawing);
    } else if (!drawing) {
      lastSyncedDrawingId = null;
    }
  });

  function showFeedback(msg: string) {
    feedbackMsg = msg;
    setTimeout(() => {
      if (feedbackMsg === msg) feedbackMsg = null;
    }, 1800);
  }

  function handleSelectOrApply(tpl: DrawingTemplate) {
    if (mode === 'pre_draw') {
      drawingTemplateService.setActiveTemplateForTool(toolType, tpl.id);
      onSelectActiveTemplate?.(tpl.id);
    } else {
      onApplyTemplate?.(tpl);
    }
  }

  function handleClearActiveTemplate() {
    drawingTemplateService.setActiveTemplateForTool(toolType, null);
    onSelectActiveTemplate?.(null);
  }

  async function handleToggleDefault(e: MouseEvent, tpl: DrawingTemplate) {
    e.stopPropagation();
    const nextId = tpl.isDefault ? null : tpl.id;
    await drawingTemplateService.setDefaultTemplate(toolType, nextId);
  }

  async function handleOverwrite(e: MouseEvent, tpl: DrawingTemplate) {
    e.stopPropagation();
    if (!drawing) return;
    await drawingTemplateService.overwriteTemplateFromDrawing(tpl.id, drawing, includeText);
    showFeedback($tr('Template diupdate!', 'Template diperbarui!', 'Template updated!'));
  }

  function startRename(e: MouseEvent, tpl: DrawingTemplate) {
    e.stopPropagation();
    renamingId = tpl.id;
    renameDraft = tpl.name;
  }

  async function submitRename(e?: Event) {
    e?.stopPropagation();
    if (!renamingId || !renameDraft.trim()) {
      renamingId = null;
      return;
    }
    await drawingTemplateService.renameTemplate(renamingId, renameDraft.trim());
    renamingId = null;
    renameDraft = '';
  }

  async function handleDelete(e: MouseEvent, tpl: DrawingTemplate) {
    e.stopPropagation();
    await drawingTemplateService.deleteTemplate(tpl.id);
  }

  function openSaveAsForm() {
    isSaveAsOpen = true;
    includeText = hasDrawingText(drawing);
    const existingText =
      typeof drawing?.text?.value === 'string'
        ? drawing.text.value.trim()
        : typeof drawing?.text?.content === 'string'
          ? drawing.text.content.trim()
          : '';
    newTemplateName = existingText ? existingText.slice(0, 28) : '';
  }

  async function handleSaveAsSubmit(e: Event) {
    e.preventDefault();
    e.stopPropagation();
    if (!drawing || !newTemplateName.trim() || isSaving) return;

    isSaving = true;
    try {
      const created = await drawingTemplateService.saveTemplateFromDrawing(
        drawing,
        newTemplateName.trim(),
        includeText,
        { isDefault: saveAsDefault }
      );
      drawingTemplateService.setActiveTemplateForTool(toolType, created.id);
      newTemplateName = '';
      saveAsDefault = false;
      isSaveAsOpen = false;
      showFeedback($tr('Template kesimpen!', 'Template tersimpan!', 'Template saved!'));
    } finally {
      isSaving = false;
    }
  }
</script>

<div
  class="dtpl-popover"
  role="dialog"
  tabindex="-1"
  aria-label={$tr('Template Gambar', 'Template Gambar', 'Drawing Templates')}
  onclick={(e) => e.stopPropagation()}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose?.();
    }
  }}
  onpointerdown={(e) => e.stopPropagation()}
>
  <div class="dtpl-header">
    <div class="dtpl-title-group">
      <LayoutTemplate size={13} class="dtpl-title-icon" />
      <span class="dtpl-title">
        {$tr('Template', 'Template', 'Templates')}{toolLabel ? ` · ${toolLabel}` : ''}
      </span>
    </div>
    {#if onClose}
      <button
        type="button"
        class="dtpl-close-btn"
        title={$tr('Tutup', 'Tutup', 'Close')}
        onclick={(e) => {
          e.stopPropagation();
          onClose?.();
        }}
      >
        <X size={12} />
      </button>
    {/if}
  </div>

  {#if feedbackMsg}
    <div class="dtpl-feedback" role="status">{feedbackMsg}</div>
  {/if}

  <!-- Daftar Template Tersimpan -->
  <div class="dtpl-list">
    {#if mode === 'pre_draw' && (activeTemplateId !== null || hasExplicitActive)}
      <button
        type="button"
        class="dtpl-row dtpl-plain-row {activeTemplateId === null ? 'is-active' : ''}"
        onclick={handleClearActiveTemplate}
      >
        <span class="dtpl-row-name">
          {$tr('Bawaan Polos (Tanpa Template)', 'Bawaan Polos (Tanpa Template)', 'Plain Default (No Template)')}
        </span>
        {#if activeTemplateId === null}
          <Check size={12} class="dtpl-check" />
        {/if}
      </button>
    {/if}

    {#if templates.length === 0}
      <div class="dtpl-empty">
        {$tr(
          'Durung ono template gawe alat iki.',
          'Belum ada template untuk alat ini.',
          'No saved templates for this tool yet.'
        )}
      </div>
    {:else}
      {#each templates as tpl (tpl.id)}
        {@const isActive = activeTemplateId === tpl.id}
        <div class="dtpl-row-wrap {isActive ? 'is-active' : ''}">
          {#if renamingId === tpl.id}
            <form
              class="dtpl-rename-form"
              onsubmit={(e) => {
                e.preventDefault();
                void submitRename(e);
              }}
            >
              <input
                type="text"
                class="dtpl-input"
                bind:value={renameDraft}
                placeholder={$tr('Jeneng template...', 'Nama template...', 'Template name...')}
                onclick={(e) => e.stopPropagation()}
              />
              <button type="submit" class="dtpl-mini-btn accent" title={$tr('Simpen', 'Simpan', 'Save')}>
                <Check size={11} />
              </button>
              <button
                type="button"
                class="dtpl-mini-btn"
                title={$tr('Batal', 'Batal', 'Cancel')}
                onclick={(e) => {
                  e.stopPropagation();
                  renamingId = null;
                }}
              >
                <X size={11} />
              </button>
            </form>
          {:else}
            <button
              type="button"
              class="dtpl-row-main"
              onclick={() => handleSelectOrApply(tpl)}
              title={mode === 'pre_draw'
                ? $tr('Pilih dadi template aktif', 'Pilih sebagai template aktif', 'Set as active template')
                : $tr('Pasang template iki', 'Terapkan template ini', 'Apply this template')}
            >
              <span
                class="dtpl-color-swatch"
                style="background-color: {tpl.style?.lineColor || '#38BDF8'};"
              ></span>
              <span class="dtpl-row-name">{tpl.name}</span>
              {#if tpl.includeText && tpl.text}
                {@const tplLabel = (tpl.text?.value || tpl.text?.content || '').trim()}
                <span
                  class="dtpl-text-pill"
                  title={$tr(
                    `Gawa teks & tipografi label${tplLabel ? `: "${tplLabel}"` : ''}`,
                    `Menyertakan teks & tipografi label${tplLabel ? `: "${tplLabel}"` : ''}`,
                    `Includes label text & typography${tplLabel ? `: "${tplLabel}"` : ''}`
                  )}
                >
                  <Type size={9} />
                  <span>
                    {tplLabel ? `"${tplLabel.length > 8 ? `${tplLabel.slice(0, 8)}…` : tplLabel}"` : ''}{tplLabel && tpl.text.fontSize ? ' · ' : ''}{tpl.text.fontSize ? `${tpl.text.fontSize}px` : ''}{tpl.text.bold ? ' B' : ''}{tpl.text.italic ? ' I' : ''}
                  </span>
                </span>
              {/if}
              {#if mode === 'pre_draw' && isActive}
                <Check size={12} class="dtpl-check" />
              {/if}
            </button>

            <div class="dtpl-row-actions">
              <button
                type="button"
                class="dtpl-mini-btn {tpl.isDefault ? 'starred' : ''}"
                title={tpl.isDefault
                  ? $tr('Hapus teko Default', 'Hapus status Default', 'Remove Default')
                  : $tr('Dadekno Default', 'Jadikan Default', 'Set as Default')}
                onclick={(e) => handleToggleDefault(e, tpl)}
              >
                <Star size={11} fill={tpl.isDefault ? '#E5A93C' : 'transparent'} />
              </button>

              {#if mode === 'manage' && drawing}
                <button
                  type="button"
                  class="dtpl-mini-btn"
                  title={$tr('Timpa karo objek saiki', 'Timpa dengan objek saat ini', 'Overwrite with current drawing')}
                  onclick={(e) => handleOverwrite(e, tpl)}
                >
                  <RefreshCw size={11} />
                </button>
                <button
                  type="button"
                  class="dtpl-mini-btn"
                  title={$tr('Ganti Jeneng', 'Ubah Nama', 'Rename')}
                  onclick={(e) => startRename(e, tpl)}
                >
                  <Pencil size={11} />
                </button>
              {/if}

              <button
                type="button"
                class="dtpl-mini-btn danger"
                title={$tr('Busek Template', 'Hapus Template', 'Delete Template')}
                onclick={(e) => handleDelete(e, tpl)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          {/if}
        </div>
      {/each}
    {/if}
  </div>

  <!-- Footer Aksi Simpan Baru (Mode Manage) -->
  {#if mode === 'manage' && drawing}
    <div class="dtpl-footer">
      {#if !isSaveAsOpen}
        <label class="dtpl-checkbox-row" title={$tr(
          'Centang ben label teks otomatis kesimpen & kepasang bareng gaya',
          'Centang agar label teks ikut tersimpan & diterapkan bersama gaya',
          'Check to save & apply the text label along with the style'
        )}>
          <input type="checkbox" bind:checked={includeText} />
          <span>{$tr('Gawa teks label', 'Sertakan teks label', 'Include text label')}</span>
        </label>

        <button
          type="button"
          class="dtpl-save-trigger"
          onclick={(e) => {
            e.stopPropagation();
            openSaveAsForm();
          }}
        >
          <Plus size={12} />
          <span>{$tr('Simpen Dadi Template...', 'Simpan Sebagai...', 'Save As...')}</span>
        </button>
      {:else}
        <form class="dtpl-save-form" onsubmit={handleSaveAsSubmit}>
          <input
            type="text"
            class="dtpl-input"
            bind:value={newTemplateName}
            placeholder={$tr('Jeneng (mis. OB 1H)...', 'Nama (mis. OB 1H)...', 'Name (e.g. OB 1H)...')}
            onclick={(e) => e.stopPropagation()}
          />
          <label class="dtpl-checkbox-row">
            <input type="checkbox" bind:checked={includeText} />
            <span>{$tr('Gawa teks label', 'Sertakan teks label', 'Include text label')}</span>
          </label>
          <label class="dtpl-checkbox-row">
            <input type="checkbox" bind:checked={saveAsDefault} />
            <span>{$tr('Dadekno default', 'Jadikan default', 'Set as default')}</span>
          </label>
          <div class="dtpl-save-actions">
            <button
              type="button"
              class="dtpl-btn-secondary"
              onclick={(e) => {
                e.stopPropagation();
                isSaveAsOpen = false;
              }}
            >
              {$tr('Batal', 'Batal', 'Cancel')}
            </button>
            <button
              type="submit"
              class="dtpl-btn-primary"
              disabled={!newTemplateName.trim() || isSaving}
            >
              {$tr('Simpen', 'Simpan', 'Save')}
            </button>
          </div>
        </form>
      {/if}
    </div>
  {/if}
</div>

<style>
  .dtpl-popover {
    width: 248px;
    background-color: var(--bg-panel, #171717);
    color: var(--text-main, #f7f7f7);
    border: none;
    border-radius: var(--radius-lg, 8px);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    z-index: 1200;
    user-select: none;
  }

  .dtpl-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 6px;
    background-color: var(--bg-elevated, #1e1e1e);
    border-radius: var(--radius-sm, 5px);
  }

  .dtpl-title-group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .dtpl-title-group :global(.dtpl-title-icon) {
    color: var(--brand-cyan, #38bdf8);
    flex-shrink: 0;
  }

  .dtpl-title {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-main, #f7f7f7);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dtpl-close-btn {
    background: transparent;
    border: none;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
    padding: 2px;
    border-radius: var(--radius-xs, 4px);
    display: flex;
    align-items: center;
  }

  .dtpl-close-btn:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtpl-feedback {
    font-size: 10px;
    font-weight: 600;
    color: var(--brand-cyan, #38bdf8);
    background-color: var(--bg-elevated, #1e1e1e);
    padding: 4px 8px;
    border-radius: var(--radius-sm, 5px);
  }

  .dtpl-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    max-height: 210px;
    overflow-y: auto;
  }

  .dtpl-empty {
    font-size: 10.5px;
    color: var(--text-dim, #808080);
    padding: 10px 8px;
    text-align: center;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
  }

  .dtpl-row-wrap {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 5px;
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
    transition: background-color 0.12s ease;
  }

  .dtpl-row-wrap:hover {
    background-color: var(--bg-hover, #262626);
  }

  .dtpl-row-wrap.is-active {
    background-color: var(--bg-elevated, #1e1e1e);
    box-shadow: inset 2.5px 0 0 var(--brand-primary, #ff69b4);
  }

  .dtpl-row,
  .dtpl-row-main {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    background: transparent;
    border: none;
    color: var(--text-main, #f7f7f7);
    font-size: 11px;
    text-align: left;
    cursor: pointer;
    padding: 3px 2px;
    min-width: 0;
  }

  .dtpl-plain-row {
    background-color: var(--bg-container, #141414);
    border-radius: var(--radius-sm, 5px);
    padding: 5px 8px;
    justify-content: space-between;
    color: var(--text-muted, #a3a3a3);
  }

  .dtpl-plain-row:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtpl-plain-row.is-active {
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-main, #f7f7f7);
    box-shadow: inset 2.5px 0 0 var(--brand-cyan, #38bdf8);
  }

  .dtpl-color-swatch {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .dtpl-row-name {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 500;
  }

  .dtpl-text-pill {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 4px;
    border-radius: var(--radius-xs, 4px);
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--brand-cyan, #38bdf8);
    font-size: 9px;
    max-width: 72px;
    overflow: hidden;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .dtpl-row-main :global(.dtpl-check),
  .dtpl-plain-row :global(.dtpl-check) {
    color: var(--brand-cyan, #38bdf8);
    flex-shrink: 0;
  }

  .dtpl-row-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .dtpl-mini-btn {
    background: transparent;
    border: none;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
    padding: 3px;
    border-radius: var(--radius-xs, 4px);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .dtpl-mini-btn:hover {
    background-color: var(--bg-active, #2e2e2e);
    color: var(--text-main, #f7f7f7);
  }

  .dtpl-mini-btn.starred {
    color: #e5a93c;
  }

  .dtpl-mini-btn.accent {
    color: var(--brand-cyan, #38bdf8);
  }

  .dtpl-mini-btn.danger:hover {
    color: var(--status-danger, #ff4466);
  }

  .dtpl-rename-form {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
  }

  .dtpl-footer {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 6px 0 0;
    margin-top: 2px;
    background: linear-gradient(to bottom, var(--bg-shell, #08080a) 0 2px, transparent 2px);
  }

  .dtpl-checkbox-row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
    color: var(--text-muted, #a3a3a3);
    cursor: pointer;
    padding: 2px 4px;
  }

  .dtpl-checkbox-row input {
    accent-color: var(--brand-primary, #ff69b4);
    cursor: pointer;
  }

  .dtpl-save-trigger {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    width: 100%;
    padding: 6px 8px;
    background-color: var(--bg-elevated, #1e1e1e);
    border: none;
    border-radius: var(--radius-sm, 5px);
    color: var(--text-main, #f7f7f7);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.12s ease;
  }

  .dtpl-save-trigger:hover {
    background-color: var(--bg-hover, #262626);
  }

  .dtpl-save-form {
    display: flex;
    flex-direction: column;
    gap: 5px;
    background-color: var(--bg-container, #141414);
    padding: 6px;
    border-radius: var(--radius-md, 6px);
  }

  .dtpl-input {
    width: 100%;
    height: 26px;
    background-color: var(--bg-base, #121212);
    border: none;
    border-radius: var(--radius-sm, 5px);
    padding: 0 8px;
    font-size: 11px;
    color: var(--text-main, #f7f7f7);
    outline: none;
    box-sizing: border-box;
  }

  .dtpl-input:focus {
    box-shadow: 0 0 0 1.5px var(--border-focus, #ff69b4);
  }

  .dtpl-save-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
  }

  .dtpl-btn-secondary,
  .dtpl-btn-primary {
    padding: 4px 10px;
    border-radius: var(--radius-sm, 5px);
    border: none;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }

  .dtpl-btn-secondary {
    background-color: var(--bg-elevated, #1e1e1e);
    color: var(--text-muted, #a3a3a3);
  }

  .dtpl-btn-secondary:hover {
    background-color: var(--bg-hover, #262626);
    color: var(--text-main, #f7f7f7);
  }

  .dtpl-btn-primary {
    background-color: var(--brand-primary, #ff69b4);
    color: var(--on-brand-primary, #000000);
  }

  .dtpl-btn-primary:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
