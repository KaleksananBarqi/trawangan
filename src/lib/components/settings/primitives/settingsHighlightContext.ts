import { getContext, setContext } from 'svelte';

/**
 * Fungsi getter reaktif untuk membaca ID pengaturan yang sedang di-highlight.
 */
export type SettingsHighlightGetter = () => string | null;

const SETTINGS_HIGHLIGHT_CONTEXT_KEY = Symbol('trawangan:settings-highlight');

const DEFAULT_HIGHLIGHT_GETTER: SettingsHighlightGetter = () => null;

/**
 * Memasang context highlight pengaturan di level `SettingsModal` agar seluruh
 * `SettingRow` dan `SettingsSection` di dalam tab lazy-loaded dapat bereaksi
 * terhadap hasil pencarian/deep-link tanpa prop drilling.
 */
export function setSettingsHighlightContext(getHighlightedId: SettingsHighlightGetter): void {
  setContext(SETTINGS_HIGHLIGHT_CONTEXT_KEY, getHighlightedId);
}

/**
 * Membaca getter ID pengaturan yang sedang di-highlight.
 * Mengembalikan fungsi aman `() => null` saat komponen dirender standalone atau di unit test.
 */
export function useSettingsHighlightContext(): SettingsHighlightGetter {
  return getContext<SettingsHighlightGetter | undefined>(SETTINGS_HIGHLIGHT_CONTEXT_KEY) ?? DEFAULT_HIGHLIGHT_GETTER;
}
