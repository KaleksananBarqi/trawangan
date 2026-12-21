/**
 * Module dalam (`ThemeEditorController`) untuk mengelola logika editor tema
 * (`In-Place Theme Color Editing`, *fork-on-edit* untuk preset bawaan, validasi nama unik
 * `User Theme Preset` saat Save As/Rename, dan sanitasi warna hex 9 dimensi).
 */

import { THEME_PRESETS, buildCustomPaletteFromPreset } from '../constants/themes';
import type {
  AppSettings,
  CustomThemeDefinition,
  CustomThemePalette,
} from '../types/market';
import { transitionThemeState } from './themeEngine';

export interface ThemeEditSession {
  editingUserThemeId: string | null;
  editingUserThemeName: string | null;
  palette: CustomThemePalette;
  isForkedFromBuiltIn: boolean;
}

/** Menormalkan input warna hex 3/6 digit ke format `#RRGGBB` huruf besar, atau `null` bila tidak valid. */
export function sanitizeHexColor(val: string): string | null {
  const cleaned = (val || '').trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  if (/^#[0-9A-Fa-f]{3}$/.test(cleaned)) {
    const r = cleaned[1];
    const g = cleaned[2];
    const b = cleaned[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

/**
 * Memulai sesi edit palet untuk satu preset.
 * - Jika `preset` merupakan `User Theme Preset`: masuk ke mode *In-Place Theme Color Editing*.
 * - Jika `preset` merupakan preset bawaan: otomatis melakukan *fork* menjadi salinan palet baru
 *   tanpa menimpa preset resmi bawaan.
 */
export function beginThemeColorEdit(
  preset: { id: string; name: string },
  savedUserThemes: CustomThemeDefinition[]
): ThemeEditSession {
  const userTheme = savedUserThemes.find((t) => t.id === preset.id);
  if (userTheme) {
    const cloned: CustomThemePalette = userTheme.palette
      ? JSON.parse(JSON.stringify(userTheme.palette))
      : buildCustomPaletteFromPreset(preset.id as any, savedUserThemes);
    cloned.enabled = true;
    return {
      editingUserThemeId: userTheme.id,
      editingUserThemeName: userTheme.name,
      palette: cloned,
      isForkedFromBuiltIn: false,
    };
  }

  const forked = buildCustomPaletteFromPreset(preset.id as any, savedUserThemes);
  forked.enabled = true;
  return {
    editingUserThemeId: null,
    editingUserThemeName: null,
    palette: forked,
    isForkedFromBuiltIn: true,
  };
}

/**
 * Memvalidasi nama `User Theme Preset` agar tidak kosong dan tidak bentrok dengan
 * preset bawaan maupun preset pengguna lain.
 */
export function validateUserThemeName(
  rawName: string,
  savedUserThemes: CustomThemeDefinition[],
  excludeThemeId?: string | null
): { ok: true; cleanName: string } | { ok: false; error: string } {
  const cleanName = (rawName || '').trim();
  if (!cleanName) {
    return { ok: false, error: 'Nama tema tidak boleh kosong.' };
  }

  const lowerName = cleanName.toLowerCase();
  const isBuiltInDuplicate = Object.values(THEME_PRESETS).some(
    (p) =>
      p.name.trim().toLowerCase() === lowerName ||
      p.id.toLowerCase() === lowerName
  );
  const isUserDuplicate = savedUserThemes.some(
    (t) =>
      t.id !== excludeThemeId &&
      t.name.trim().toLowerCase() === lowerName
  );

  if (isBuiltInDuplicate || isUserDuplicate) {
    return { ok: false, error: 'Nama tema sudah digunakan, gunakan nama lain.' };
  }
  return { ok: true, cleanName };
}

/** Membuat patch pengaturan untuk menyimpan perubahan *in-place* pada `User Theme Preset`. */
export function commitInPlaceUserThemeEdit(
  settings: AppSettings,
  themeId: string,
  palette: CustomThemePalette,
  isDark: boolean
): Partial<AppSettings> {
  return transitionThemeState(settings, {
    type: 'UPDATE_USER_THEME_PALETTE',
    themeId,
    palette,
    mode: isDark ? 'dark' : 'light',
  });
}

/** Membuat patch pengaturan untuk menyimpan palet aktif sebagai `User Theme Preset` baru. */
export function commitSaveAsUserTheme(
  settings: AppSettings,
  rawName: string,
  mode: 'dark' | 'light',
  palette: CustomThemePalette
): { ok: true; cleanName: string; patch: Partial<AppSettings> } | { ok: false; error: string } {
  const check = validateUserThemeName(rawName, settings.savedUserThemes ?? []);
  if (!check.ok) return check;
  const patch = transitionThemeState(settings, {
    type: 'SAVE_USER_THEME',
    name: check.cleanName,
    mode,
    palette,
  });
  return { ok: true, cleanName: check.cleanName, patch };
}
