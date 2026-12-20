<script lang="ts">
  import { X, AlertTriangle } from '@lucide/svelte';
  import type { ImageAttachmentInput } from '../../services/aiChatService';
  import { tr } from '../../i18n';

  interface Props {
    attachments: ImageAttachmentInput[];
    supportsVision: boolean;
    onRemove: (index: number) => void;
  }

  let { attachments, supportsVision, onRemove }: Props = $props();
</script>

{#if attachments.length > 0}
  <div class="attach-wrap">
    {#if !supportsVision}
      <div class="vision-warn">
        <AlertTriangle size={11} />
        <span>
          {$tr(
            'Profil iki durung dicentang Supports Vision. Aktifna nang Settings -> Rembug utawa ganti model.',
            'Profil ini belum mendukung Vision. Aktifkan Supports Vision di Settings -> Rembug atau ganti model.',
            'This profile has Supports Vision disabled. Enable it in Settings -> Rembug or switch models.'
          )}
        </span>
      </div>
    {/if}
    <div class="thumb-strip">
      {#each attachments as img, idx (`att-${idx}`)}
        <div class="thumb-card">
          <img
            src={img.previewDataUrl || `data:${img.mimeType};base64,${img.dataBase64}`}
            alt={img.label || `Lampiran ${idx + 1}`}
          />
          <button
            type="button"
            class="remove-btn"
            aria-label="Hapus lampiran"
            onclick={() => onRemove(idx)}
          >
            <X size={10} />
          </button>
        </div>
      {/each}
    </div>
  </div>
{/if}

<style>
  .attach-wrap {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .vision-warn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 7px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--bear-color) 14%, var(--bg-elevated));
    font-size: 10px;
    color: var(--text-main);
  }

  .thumb-strip {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .thumb-card {
    position: relative;
    width: 56px;
    height: 42px;
    border-radius: 5px;
    overflow: hidden;
    background: var(--bg-surface);
  }

  .thumb-card img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .remove-btn {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 16px;
    height: 16px;
    border: none;
    border-radius: 999px;
    background: var(--bg-surface);
    color: var(--text-main);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    padding: 0;
  }
</style>
