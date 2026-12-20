<script lang="ts">
  import { Copy, Check, Code2, PlayCircle } from '@lucide/svelte';
  import { parseMarkdownAst, type BlockNode, type InlineNode } from '../../utils/markdownAst';
  import { validateAndDryRunPineScript } from '../../services/pineValidationService';
  import { tr } from '../../i18n';

  interface Props {
    content: string;
    activeSymbol?: string;
    activeTimeframe?: string;
    onOpenPineDraft?: (code: string) => void;
  }

  let { content, activeSymbol, activeTimeframe, onOpenPineDraft }: Props = $props();
  const blocks = $derived<BlockNode[]>(parseMarkdownAst(content));
  let copiedKey = $state<string | null>(null);
  let dryRunState = $state<Record<string, { loading: boolean; ok?: boolean; text: string }>>({});

  function isPineCode(lang: string, value: string): boolean {
    const l = lang.toLowerCase();
    if (l === 'pine' || l === 'pinescript') return true;
    return /^\s*\/\/@version=/m.test(value);
  }

  async function runPineDryRun(key: string, code: string) {
    dryRunState = { ...dryRunState, [key]: { loading: true, text: '...' } };
    try {
      const res = await validateAndDryRunPineScript({
        code,
        symbol: activeSymbol,
        timeframe: activeTimeframe,
      });
      const ok = Boolean((res as any)?.valid ?? (res as any)?.ok ?? !(res as any)?.errors?.length);
      const errMsg = Array.isArray((res as any)?.errors) && (res as any).errors.length > 0
        ? String((res as any).errors[0]?.message || (res as any).errors[0])
        : '';
      dryRunState = {
        ...dryRunState,
        [key]: {
          loading: false,
          ok,
          text: ok ? 'Valid' : errMsg || 'Error',
        },
      };
    } catch (err) {
      dryRunState = {
        ...dryRunState,
        [key]: { loading: false, ok: false, text: String(err) },
      };
    }
  }

  async function copyCode(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copiedKey = key;
      setTimeout(() => {
        if (copiedKey === key) copiedKey = null;
      }, 1600);
    } catch {
      // Abaikan kegagalan izin clipboard di environment terbatas
    }
  }
</script>

{#snippet renderInline(nodes: InlineNode[])}
  {#each nodes as node}
    {#if node.type === 'text'}
      {node.value}
    {:else if node.type === 'code'}
      <code class="md-inline-code mono-nums">{node.value}</code>
    {:else if node.type === 'bold'}
      <strong>{@render renderInline(node.children)}</strong>
    {:else if node.type === 'italic'}
      <em>{@render renderInline(node.children)}</em>
    {:else if node.type === 'strike'}
      <del>{@render renderInline(node.children)}</del>
    {:else if node.type === 'link'}
      <a class="md-link" href={node.href} target="_blank" rel="noopener noreferrer">{@render renderInline(node.label)}</a>
    {/if}
  {/each}
{/snippet}

{#snippet renderBlocks(list: BlockNode[], prefix: string)}
  {#each list as block, idx (`${prefix}-${idx}`)}
    {#if block.type === 'heading'}
      {#if block.level === 1}
        <h1 class="md-h md-h1">{@render renderInline(block.children)}</h1>
      {:else if block.level === 2}
        <h2 class="md-h md-h2">{@render renderInline(block.children)}</h2>
      {:else if block.level === 3}
        <h3 class="md-h md-h3">{@render renderInline(block.children)}</h3>
      {:else}
        <h4 class="md-h md-h4">{@render renderInline(block.children)}</h4>
      {/if}
    {:else if block.type === 'paragraph'}
      <p class="md-p">{@render renderInline(block.children)}</p>
    {:else if block.type === 'code'}
      {@const blockKey = `${prefix}-${idx}`}
      {@const pine = isPineCode(block.lang, block.value)}
      <div class="md-code-block">
        <div class="md-code-head">
          <span class="md-code-lang mono-nums">{block.lang || (pine ? 'pine' : 'text')}</span>
          <div class="md-code-actions">
            {#if pine}
              <button
                type="button"
                class="md-action-btn"
                disabled={dryRunState[blockKey]?.loading}
                onclick={() => runPineDryRun(blockKey, block.value)}
              >
                <PlayCircle size={11} />
                <span>{$tr('Dry-Run', 'Uji Dry-Run', 'Dry-Run')}</span>
              </button>
              {#if onOpenPineDraft}
                <button
                  type="button"
                  class="md-action-btn accent"
                  onclick={() => onOpenPineDraft(block.value)}
                >
                  <Code2 size={11} />
                  <span>{$tr('Buka Pine', 'Buka di Pine Editor', 'Open in Pine')}</span>
                </button>
              {/if}
            {/if}
            <button
              type="button"
              class="md-copy-btn"
              aria-label="Salin kode"
              onclick={() => copyCode(blockKey, block.value)}
            >
              {#if copiedKey === blockKey}
                <Check size={12} />
              {:else}
                <Copy size={12} />
              {/if}
            </button>
          </div>
        </div>
        {#if dryRunState[blockKey] && !dryRunState[blockKey].loading}
          <div
            class="md-dryrun-bar mono-nums"
            class:ok={dryRunState[blockKey].ok}
            class:err={!dryRunState[blockKey].ok}
          >
            {dryRunState[blockKey].ok ? '✓ Dry-Run Valid' : `✗ ${dryRunState[blockKey].text}`}
          </div>
        {/if}
        <pre class="md-pre mono-nums"><code>{block.value}</code></pre>
      </div>
    {:else if block.type === 'blockquote'}
      <blockquote class="md-quote">
        {@render renderBlocks(block.children, `${prefix}-q${idx}`)}
      </blockquote>
    {:else if block.type === 'list'}
      {#if block.ordered}
        <ol class="md-list md-ol">
          {#each block.items as item}
            <li>{@render renderInline(item)}</li>
          {/each}
        </ol>
      {:else}
        <ul class="md-list md-ul">
          {#each block.items as item}
            <li>{@render renderInline(item)}</li>
          {/each}
        </ul>
      {/if}
    {:else if block.type === 'table'}
      <div class="md-table-wrap">
        <table class="md-table mono-nums">
          <thead>
            <tr>
              {#each block.headers as h}
                <th>{@render renderInline(h)}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each block.rows as row}
              <tr>
                {#each row as cell}
                  <td>{@render renderInline(cell)}</td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if block.type === 'hr'}
      <hr class="md-hr" />
    {/if}
  {/each}
{/snippet}

<div class="md-root">
  {@render renderBlocks(blocks, 'b')}
</div>

<style>
  .md-root {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-family: var(--font-ui);
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-main);
    word-break: break-word;
  }

  .md-p {
    margin: 0;
    white-space: pre-wrap;
  }

  .md-h {
    margin: 4px 0 1px;
    font-weight: 700;
    color: var(--text-main);
    line-height: 1.3;
  }
  .md-h1 { font-size: 14.5px; }
  .md-h2 { font-size: 13.5px; }
  .md-h3 { font-size: 13px; }
  .md-h4 { font-size: 12.5px; color: var(--text-muted); }

  .md-inline-code {
    background: var(--bg-elevated);
    color: var(--brand-cyan);
    padding: 1px 4px;
    border-radius: 3px;
    font-family: var(--font-code);
    font-size: 11.5px;
  }

  .md-code-block {
    background: var(--bg-surface);
    border-radius: var(--radius-md, 6px);
    overflow: hidden;
  }

  .md-code-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px;
    background: var(--bg-elevated);
    font-size: 10.5px;
    color: var(--text-muted);
    text-transform: lowercase;
  }

  .md-copy-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 2px 4px;
    border-radius: 4px;
    display: flex;
    align-items: center;
  }
  .md-copy-btn:hover {
    background: var(--bg-hover);
    color: var(--text-main);
  }
  .md-copy-btn:focus-visible {
    outline: 1.5px solid var(--border-focus);
  }

  .md-code-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .md-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 6px;
    border: none;
    border-radius: 4px;
    background: var(--bg-surface);
    color: var(--text-muted);
    font-size: 10px;
    font-weight: 600;
    cursor: pointer;
  }
  .md-action-btn:hover {
    color: var(--text-main);
    background: var(--bg-hover);
  }
  .md-action-btn.accent {
    color: var(--brand-cyan);
    background: color-mix(in srgb, var(--brand-cyan) 14%, var(--bg-surface));
  }

  .md-dryrun-bar {
    padding: 3px 8px;
    font-family: var(--font-code);
    font-size: 10px;
    background: var(--bg-surface);
  }
  .md-dryrun-bar.ok {
    color: var(--bull-color);
  }
  .md-dryrun-bar.err {
    color: var(--bear-color);
  }

  .md-pre {
    margin: 0;
    padding: 8px 10px;
    overflow-x: auto;
    font-family: var(--font-code);
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--text-main);
  }

  .md-quote {
    margin: 2px 0;
    padding: 4px 0 4px 10px;
    box-shadow: inset 2.5px 0 0 var(--brand-primary);
    background: var(--bg-elevated);
    border-radius: 0 4px 4px 0;
    color: var(--text-muted);
  }

  .md-list {
    margin: 2px 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .md-table-wrap {
    overflow-x: auto;
    background: var(--bg-surface);
    border-radius: var(--radius-md, 6px);
  }

  .md-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
  }
  .md-table th,
  .md-table td {
    padding: 5px 8px;
    text-align: left;
  }
  .md-table th {
    background: var(--bg-elevated);
    color: var(--text-main);
    font-weight: 600;
  }
  .md-table tr:nth-child(even) td {
    background: color-mix(in srgb, var(--bg-elevated) 40%, transparent);
  }

  .md-link {
    color: var(--brand-cyan);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .md-hr {
    border: none;
    height: 1px;
    background: var(--border-subtle);
    margin: 4px 0;
  }
</style>
