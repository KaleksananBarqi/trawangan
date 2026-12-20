<script lang="ts">
  import type { RembugSlashCommandView } from '../../services/aiChatService';
  import { tr } from '../../i18n';

  interface Props {
    commands: RembugSlashCommandView[];
    selectedIndex: number;
    onSelect: (cmd: RembugSlashCommandView) => void;
  }

  let { commands, selectedIndex, onSelect }: Props = $props();
</script>

{#if commands.length > 0}
  <div class="slash-menu" role="listbox" aria-label={$tr('Daftar slash command Rembug', 'Daftar slash command Rembug', 'Rembug Slash Commands')}>
    {#each commands as cmd, idx (cmd.id)}
      <button
        type="button"
        role="option"
        aria-selected={idx === selectedIndex}
        class="slash-item"
        class:active={idx === selectedIndex}
        onclick={() => onSelect(cmd)}
      >
        <div class="slash-top">
          <span class="slash-name mono-nums">{cmd.name}</span>
          {#if cmd.autoAttachSnapshot}
            <span class="tag">VISION</span>
          {:else if cmd.prefersMutations}
            <span class="tag mut">CANVAS</span>
          {:else if !cmd.isBuiltin}
            <span class="tag custom">CUSTOM</span>
          {/if}
        </div>
        <span class="slash-desc">{cmd.description}</span>
      </button>
    {/each}
  </div>
{/if}

<style>
  .slash-menu {
    background: var(--bg-elevated);
    border-radius: var(--radius-md, 6px);
    padding: 4px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 190px;
    overflow-y: auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  }

  .slash-item {
    width: 100%;
    text-align: left;
    border: none;
    background: transparent;
    color: var(--text-main);
    padding: 6px 8px;
    border-radius: var(--radius-sm, 5px);
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .slash-item:hover,
  .slash-item.active {
    background: var(--bg-hover);
    box-shadow: inset 2px 0 0 var(--brand-primary);
  }

  .slash-top {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .slash-name {
    font-family: var(--font-code);
    font-size: 11.5px;
    font-weight: 700;
    color: var(--brand-cyan);
  }

  .slash-desc {
    font-size: 10.5px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tag {
    font-family: var(--font-code);
    font-size: 8.5px;
    font-weight: 700;
    padding: 1px 4px;
    border-radius: 3px;
    background: var(--bg-surface);
    color: var(--brand-cyan);
  }
  .tag.mut {
    color: var(--brand-primary);
  }
  .tag.custom {
    color: var(--bull-color);
  }
</style>
