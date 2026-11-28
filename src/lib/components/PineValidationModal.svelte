<script lang="ts">
  import {
    X,
    CheckCircle2,
    XCircle,
    AlertTriangle,
    Code2,
    Cpu,
    ArrowRight,
    RotateCcw,
    Loader2,
  } from '@lucide/svelte';
  import type { PineValidationResult } from '../services/pineValidationService';
  import { tr } from '../i18n';

  interface Props {
    isOpen: boolean;
    isChecking?: boolean;
    mode?: 'save' | 'apply' | 'check';
    scriptTitle?: string;
    result: PineValidationResult | null;
    onClose: () => void;
    onJumpToLine?: (line: number, column?: number) => void;
    onRetry?: () => void;
  }

  let {
    isOpen,
    isChecking = false,
    mode = 'apply',
    scriptTitle = 'Custom_Script.pine',
    result,
    onClose,
    onJumpToLine,
    onRetry,
  }: Props = $props();

  // Menerjemahkan pesan error teknis ke penjelasan ramah pengguna dalam 3 bahasa (jv/id/en)
  function getFriendlyErrorExplanation(res: PineValidationResult | null): string {
    if (!res || res.ok) return '';
    const msg = (res.message || '').toLowerCase();

    if (msg.includes('is not defined')) {
      const varMatch = /([a-zA-Z0-9_$.]+)\s+is not defined/i.exec(res.message);
      const ident = varMatch?.[1] || 'variabel/fungsi';
      return $tr(
        `Pengenal "${ident}" durung didefinisikno utawa salah ketik. Pastekno jeneng variabel, input, utawa fungsi Pine v6 wis bener.`,
        `Pengenal "${ident}" belum didefinisikan atau salah ketik. Pastikan nama variabel, input, atau fungsi Pine v6 sudah benar.`,
        `Identifier "${ident}" is not defined or misspelled. Check that the variable, input, or Pine v6 function name is declared.`
      );
    }

    if (msg.includes('unexpected token') || msg.includes('unexpected end') || msg.includes('eof')) {
      return $tr(
        'Ono tanda kurung, koma, utawa blok sintaks sing durung ditutup kanthi bener. Cek baris sing ditandhani ing editor.',
        'Terdapat tanda kurung, koma, atau blok sintaks yang belum lengkap/tertutup. Periksa baris yang ditandai di editor.',
        'There is an unclosed bracket, missing comma, or incomplete syntax block. Inspect the highlighted line in the editor.'
      );
    }

    if (msg.includes('batas waktu') || msg.includes('timeout')) {
      return $tr(
        'Eksekusi skrip kelamaan ngluwihi batas aman. Cek opo ono perulangan (loop) tanpa wates utawa kalkulasi abot.',
        'Eksekusi skrip melebihi batas waktu aman. Periksa apakah terdapat perulangan (loop) tak terbatas atau kalkulasi terlalu berat.',
        'Script execution exceeded the safe time limit. Check for infinite loops or overly expensive computations.'
      );
    }

    if (res.stage === 'syntax') {
      return $tr(
        'Parser Pine Script v6 nemokno kesalahan struktur kode. Dandanono dhisik sakdurunge dipasang nang chart.',
        'Parser Pine Script v6 menemukan kesalahan struktur kode. Perbaiki terlebih dahulu sebelum dipasang ke chart.',
        'Pine Script v6 parser detected a syntax structure error. Fix the code before mounting it to the chart.'
      );
    }

    return $tr(
      'Skrip gagal pas diuji mlaku nang sample candle (runtime dry-run). Cek detail kesalahan nang ngisor iki.',
      'Skrip gagal saat diuji pada sample candle aktif (runtime dry-run). Periksa detail kesalahan di bawah ini.',
      'Script failed during headless runtime dry-run on sample candles. Review the error details below.'
    );
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (!isOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }

  function handleJump() {
    if (!result?.line || !onJumpToLine) return;
    onJumpToLine(result.line, result.column);
    onClose();
  }
</script>

<svelte:window onkeydown={handleKeyDown} />

{#if isOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div class="validation-backdrop" onclick={onClose} role="presentation">
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="validation-modal obsidian-panel"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pine-validation-modal-title"
      tabindex="-1"
    >
      <!-- Header -->
      <div class="modal-header">
        <div class="header-left">
          <span
            class="status-icon-pill {isChecking ? 'checking' : result?.ok ? 'passed' : 'failed'}"
          >
            {#if isChecking}
              <Loader2 size={14} class="spin" />
            {:else if result?.ok}
              <CheckCircle2 size={14} />
            {:else}
              <XCircle size={14} />
            {/if}
          </span>
          <div class="title-stack">
            <h3 id="pine-validation-modal-title">
              {$tr(
                'Pemeriksaan Kode Pine Script',
                'Pemeriksaan Kode Pine Script',
                'Pine Script Code Check'
              )}
            </h3>
            <span class="script-pill mono-nums">{scriptTitle}</span>
          </div>
        </div>
        <button
          type="button"
          class="close-btn"
          onclick={onClose}
          aria-label={$tr('Tutup dialog', 'Tutup dialog', 'Close dialog')}
        >
          <X size={14} />
        </button>
      </div>

      <!-- Body -->
      <div class="modal-body">
        {#if isChecking}
          <div class="summary-banner checking">
            <Loader2 size={15} class="spin" />
            <span>
              {$tr(
                'Lagi mriksa sintaks karo ngetes mlaku nang sample candle...',
                'Memeriksa sintaks dan menjalankan runtime dry-run pada sample candle...',
                'Checking syntax and running headless dry-run on sample candles...'
              )}
            </span>
          </div>
        {:else if result}
          <!-- Overall Status Banner -->
          <div class="summary-banner {result.ok ? 'passed' : 'failed'}">
            {#if result.ok}
              <CheckCircle2 size={16} />
              <div class="banner-text">
                <strong>
                  {$tr(
                    'Kode Valid — Siap Dipasang',
                    'Kode Valid — Lolos Gerbang Pemeriksaan',
                    'Code Valid — Passed Verification Gate'
                  )}
                </strong>
                <span class="banner-sub">
                  {mode === 'save'
                    ? $tr(
                        'Skrip aman disimpen nang basis data lokal.',
                        'Skrip aman disimpan ke basis data lokal.',
                        'Script safely verified and saved to local storage.'
                      )
                    : $tr(
                        'Skrip lolos cek sintaks lan runtime dry-run sakdurunge dipasang nang chart.',
                        'Skrip lolos cek sintaks dan runtime dry-run sebelum dipasang ke chart.',
                        'Script passed syntax check and runtime dry-run before chart mounting.'
                      )}
                </span>
              </div>
            {:else}
              <AlertTriangle size={16} />
              <div class="banner-text">
                <strong>
                  {result.stage === 'syntax'
                    ? $tr(
                        'Gagal nang Tahap Sintaks — Chart Diblokir',
                        'Gagal di Tahap Sintaks — Pemasangan Diblokir',
                        'Failed at Syntax Stage — Chart Mount Blocked'
                      )
                    : $tr(
                        'Gagal nang Runtime Dry-Run — Chart Diblokir',
                        'Gagal di Runtime Dry-Run — Pemasangan Diblokir',
                        'Failed at Runtime Dry-Run — Chart Mount Blocked'
                      )}
                </strong>
                <span class="banner-sub">
                  {$tr(
                    'Indikator ora bakal dipasang nang chart sakdurunge error didandani.',
                    'Skrip tidak disimpan maupun dipasang ke chart sebelum error diperbaiki.',
                    'Script was not saved or mounted to the chart until the error is resolved.'
                  )}
                </span>
              </div>
            {/if}
          </div>

          <!-- 2-Stage Verification Checklist -->
          <div class="stages-grid">
            <!-- Stage 1: Syntax -->
            <div class="stage-row {result.syntaxPassed ? 'ok' : 'err'}">
              <div class="stage-meta">
                <Code2 size={14} />
                <div class="stage-labels">
                  <span class="stage-title">
                    {$tr(
                      '1. Cek Sintaks & Transpilasi (prepare)',
                      '1. Cek Sintaks & Transpilasi (prepare)',
                      '1. Syntax & Transpile Check (prepare)'
                    )}
                  </span>
                  <span class="stage-desc">
                    {result.syntaxPassed
                      ? $tr(
                          `Struktur Pine v6 sah (${result.declarationType}).`,
                          `Struktur Pine v6 sah (${result.declarationType}).`,
                          `Valid Pine v6 structure (${result.declarationType}).`
                        )
                      : $tr(
                          'Ditemokno kesalahan sintaks Pine Script.',
                          'Ditemukan kesalahan sintaks Pine Script.',
                          'Pine Script syntax error detected.'
                        )}
                  </span>
                </div>
              </div>
              <span class="stage-badge {result.syntaxPassed ? 'badge-ok' : 'badge-err'}">
                {result.syntaxPassed
                  ? $tr('LULUS', 'LULUS', 'PASSED')
                  : $tr('GAGAL', 'GAGAL', 'FAILED')}
              </span>
            </div>

            <!-- Stage 2: Runtime Dry-Run -->
            <div
              class="stage-row {!result.syntaxPassed ? 'skipped' : result.runtimePassed ? 'ok' : 'err'}"
            >
              <div class="stage-meta">
                <Cpu size={14} />
                <div class="stage-labels">
                  <span class="stage-title">
                    {$tr(
                      '2. Runtime Dry-Run (Worker Headless)',
                      '2. Runtime Dry-Run (Worker Headless)',
                      '2. Headless Runtime Dry-Run'
                    )}
                  </span>
                  <span class="stage-desc mono-nums">
                    {#if !result.syntaxPassed}
                      {$tr(
                        'Dilewati mergo tahap sintaks gagal.',
                        'Dilewati karena tahap sintaks gagal.',
                        'Skipped because syntax check failed.'
                      )}
                    {:else}
                      {result.sampleBarsCount} sample bars · {result.durationMs}ms
                      {result.usedSyntheticFallback
                        ? $tr(' (sample cadangan)', ' (sample cadangan)', ' (fallback sample)')
                        : $tr(' (candle chart aktif)', ' (candle chart aktif)', ' (active chart bars)')}
                    {/if}
                  </span>
                </div>
              </div>
              <span
                class="stage-badge {!result.syntaxPassed
                  ? 'badge-skip'
                  : result.runtimePassed
                    ? 'badge-ok'
                    : 'badge-err'}"
              >
                {#if !result.syntaxPassed}
                  {$tr('DILEWATI', 'DILEWATI', 'SKIPPED')}
                {:else if result.runtimePassed}
                  {$tr('LULUS', 'LULUS', 'PASSED')}
                {:else}
                  {$tr('GAGAL', 'GAGAL', 'FAILED')}
                {/if}
              </span>
            </div>
          </div>

          <!-- Error Diagnostic Box -->
          {#if !result.ok}
            <div class="error-diagnostic-card">
              <div class="diag-header">
                <span class="diag-label">
                  {$tr('Detail Penyebab Error', 'Detail Penyebab Error', 'Error Diagnostic')}
                </span>
                {#if result.line}
                  <div class="diag-location-group">
                    <span class="line-pill mono-nums">
                      {$tr('Baris', 'Baris', 'Line')} {result.line}{#if result.column}, {$tr('Kolom', 'Kolom', 'Col')} {result.column}{/if}
                    </span>
                    {#if onJumpToLine}
                      <button type="button" class="jump-inline-btn" onclick={handleJump}>
                        <span>{$tr('Lompat ke Baris', 'Lompat ke Baris', 'Jump to Line')}</span>
                        <ArrowRight size={11} />
                      </button>
                    {/if}
                  </div>
                {/if}
              </div>

              <p class="friendly-explanation">{getFriendlyErrorExplanation(result)}</p>

              <pre class="raw-error-box mono-nums">{result.message}</pre>
            </div>
          {/if}
        {/if}
      </div>

      <!-- Footer -->
      <div class="modal-footer">
        {#if !isChecking && result && !result.ok && onRetry}
          <button type="button" class="btn-secondary" onclick={onRetry}>
            <RotateCcw size={12} />
            <span>{$tr('Cek Maneh', 'Periksa Ulang', 'Re-check')}</span>
          </button>
        {/if}

        {#if !isChecking && result && !result.ok && result.line && onJumpToLine}
          <button type="button" class="btn-primary" onclick={handleJump}>
            <span>
              {$tr(
                `Lompat nang Baris ${result.line}`,
                `Lompat ke Baris ${result.line}`,
                `Jump to Line ${result.line}`
              )}
            </span>
            <ArrowRight size={12} />
          </button>
        {:else}
          <button type="button" class="btn-secondary" onclick={onClose}>
            <span>{$tr('Tutup', 'Tutup', 'Close')}</span>
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .validation-backdrop {
    position: fixed;
    inset: 0;
    background-color: rgba(4, 4, 6, 0.72);
    backdrop-filter: blur(2px);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 950;
    padding: 16px;
  }

  .validation-modal {
    width: 100%;
    max-width: 520px;
    background-color: var(--bg-panel);
    border: 1px solid var(--border-bright);
    border-radius: var(--radius-lg);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.65);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    background-color: var(--bg-container);
    border-bottom: 1px solid var(--border-hairline);
    gap: 10px;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .status-icon-pill {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-md);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .status-icon-pill.checking {
    background-color: color-mix(in srgb, var(--brand-cyan) 14%, transparent);
    color: var(--brand-cyan);
  }

  .status-icon-pill.passed {
    background-color: color-mix(in srgb, var(--bull-text) 14%, transparent);
    color: var(--bull-text);
  }

  .status-icon-pill.failed {
    background-color: color-mix(in srgb, var(--status-danger) 16%, transparent);
    color: var(--status-danger);
  }

  .title-stack {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .title-stack h3 {
    margin: 0;
    font-size: var(--font-size-md, 12px);
    font-weight: 700;
    color: var(--text-main);
  }

  .script-pill {
    font-size: var(--font-size-xs, 9px);
    color: var(--text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .close-btn {
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    color: var(--text-muted);
    padding: 4px;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .close-btn:hover {
    color: var(--text-main);
    background-color: var(--bg-hover);
  }

  .modal-body {
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .summary-banner {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    font-size: var(--font-size-base, 11px);
  }

  .summary-banner.checking {
    background-color: color-mix(in srgb, var(--brand-cyan) 10%, var(--bg-container));
    border: 1px solid color-mix(in srgb, var(--brand-cyan) 28%, transparent);
    color: var(--brand-cyan);
    align-items: center;
  }

  .summary-banner.passed {
    background-color: color-mix(in srgb, var(--bull-text) 10%, var(--bg-container));
    border: 1px solid color-mix(in srgb, var(--bull-text) 28%, transparent);
    color: var(--bull-text);
  }

  .summary-banner.failed {
    background-color: color-mix(in srgb, var(--status-danger) 10%, var(--bg-container));
    border: 1px solid color-mix(in srgb, var(--status-danger) 30%, transparent);
    color: var(--status-danger);
  }

  .banner-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .banner-text strong {
    font-size: var(--font-size-base, 11px);
    font-weight: 700;
  }

  .banner-sub {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-muted);
    line-height: 1.4;
  }

  .stages-grid {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .stage-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 11px;
    border-radius: var(--radius-md);
    background-color: var(--bg-container);
    border: 1px solid var(--border-hairline);
  }

  .stage-row.ok {
    border-color: color-mix(in srgb, var(--bull-text) 22%, var(--border-hairline));
  }

  .stage-row.err {
    border-color: color-mix(in srgb, var(--status-danger) 32%, var(--border-hairline));
  }

  .stage-meta {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
    color: var(--text-muted);
  }

  .stage-labels {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .stage-title {
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    color: var(--text-main);
  }

  .stage-desc {
    font-size: var(--font-size-sm, 10px);
    color: var(--text-dim);
  }

  .stage-badge {
    font-size: var(--font-size-xs, 9px);
    font-weight: 800;
    letter-spacing: 0.04em;
    padding: 2px 7px;
    border-radius: var(--radius-xs);
    flex-shrink: 0;
  }

  .badge-ok {
    background-color: color-mix(in srgb, var(--bull-text) 14%, transparent);
    color: var(--bull-text);
  }

  .badge-err {
    background-color: color-mix(in srgb, var(--status-danger) 16%, transparent);
    color: var(--status-danger);
  }

  .badge-skip {
    background-color: var(--bg-elevated);
    color: var(--text-dim);
  }

  .error-diagnostic-card {
    background-color: var(--bg-container);
    border: 1px solid color-mix(in srgb, var(--status-danger) 28%, var(--border-hairline));
    border-radius: var(--radius-md);
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .diag-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .diag-label {
    font-size: var(--font-size-sm, 10px);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text-muted);
  }

  .diag-location-group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .line-pill {
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    padding: 2px 6px;
    border-radius: var(--radius-xs);
    background-color: color-mix(in srgb, var(--status-warn) 14%, transparent);
    color: var(--status-warn);
  }

  .jump-inline-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background-color: color-mix(in srgb, var(--brand-primary) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--brand-primary) 34%, transparent);
    color: var(--brand-primary);
    font-size: var(--font-size-xs, 9px);
    font-weight: 700;
    padding: 2px 7px;
    border-radius: var(--radius-xs);
    cursor: pointer;
  }

  .jump-inline-btn:hover {
    background-color: color-mix(in srgb, var(--brand-primary) 24%, transparent);
  }

  .friendly-explanation {
    margin: 0;
    font-size: var(--font-size-base, 11px);
    line-height: 1.45;
    color: var(--text-main);
  }

  .raw-error-box {
    margin: 0;
    padding: 8px 10px;
    background-color: var(--bg-darkest);
    border: 1px solid var(--border-hairline);
    border-radius: var(--radius-xs);
    color: var(--status-danger);
    font-family: var(--font-code);
    font-size: var(--font-size-sm, 10px);
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 120px;
    overflow-y: auto;
  }

  .modal-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 10px 14px;
    background-color: var(--bg-container);
    border-top: 1px solid var(--border-hairline);
  }

  .btn-primary,
  .btn-secondary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: var(--radius-sm);
    font-size: var(--font-size-base, 11px);
    font-weight: 600;
    cursor: pointer;
    transition: all 0.14s ease;
  }

  .btn-primary {
    background-color: var(--brand-primary);
    border: 1px solid var(--brand-primary);
    color: var(--on-brand-primary, #000000);
  }

  .btn-primary:hover {
    filter: brightness(1.08);
  }

  .btn-secondary {
    background-color: var(--bg-elevated);
    border: 1px solid var(--border-medium);
    color: var(--text-main);
  }

  .btn-secondary:hover {
    background-color: var(--bg-hover);
  }

  :global(.spin) {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }
</style>
