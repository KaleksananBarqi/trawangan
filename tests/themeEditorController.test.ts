import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  beginThemeColorEdit,
  commitInPlaceUserThemeEdit,
  commitSaveAsUserTheme,
  sanitizeHexColor,
  validateUserThemeName,
} from '../src/lib/services/themeEditorController';
import type { AppSettings, CustomThemeDefinition, CustomThemePalette } from '../src/lib/types/market';

const samplePalette: CustomThemePalette = {
  enabled: true,
  candles: {
    bullBody: '#00FF88',
    bullWick: '#00FF88',
    bullBorder: '#00FF88',
    bearBody: '#FF69B4',
    bearWick: '#FF69B4',
    bearBorder: '#FF69B4',
  },
  general: {
    background: '#0F0F0F',
    foreground: '#1A1A1A',
    textColor: '#F7F7F7',
  },
};

const savedUserTheme: CustomThemeDefinition = {
  id: 'user_custom_1',
  name: 'Malam Jogja',
  mode: 'dark',
  palette: samplePalette,
  createdAt: 1000,
  updatedAt: 1000,
};

const baseSettings = {
  colorModePreference: 'dark',
  themePreset: 'signature',
  chartThemePreset: 'signature',
  syncChartWithAppTheme: true,
  savedUserThemes: [savedUserTheme],
} as AppSettings;

describe('themeEditorController', () => {
  it('menormalkan hex 3 dan 6 digit serta menolak format tidak valid', () => {
    assert.equal(sanitizeHexColor('#abc'), '#AABBCC');
    assert.equal(sanitizeHexColor(' #ff69b4 '), '#FF69B4');
    assert.equal(sanitizeHexColor('not-a-color'), null);
  });

  it('melakukan in-place edit untuk user preset dan fork-on-edit untuk preset bawaan', () => {
    const userEdit = beginThemeColorEdit(
      { id: 'user_custom_1', name: 'Malam Jogja' },
      [savedUserTheme]
    );
    assert.equal(userEdit.isForkedFromBuiltIn, false);
    assert.equal(userEdit.editingUserThemeId, 'user_custom_1');
    assert.equal(userEdit.palette.enabled, true);
    // Mutasi hasil edit tidak boleh mencemari objek preset tersimpan
    userEdit.palette.candles.bullBody = '#123456';
    assert.equal(savedUserTheme.palette.candles.bullBody, '#00FF88');

    const builtInFork = beginThemeColorEdit(
      { id: 'signature', name: 'Signature' },
      [savedUserTheme]
    );
    assert.equal(builtInFork.isForkedFromBuiltIn, true);
    assert.equal(builtInFork.editingUserThemeId, null);
    assert.equal(builtInFork.palette.enabled, true);
  });

  it('memvalidasi nama tema unik untuk Save As maupun Rename', () => {
    assert.equal(validateUserThemeName('   ', [savedUserTheme]).ok, false);
    assert.equal(validateUserThemeName('Signature', [savedUserTheme]).ok, false);
    assert.equal(validateUserThemeName('malam jogja', [savedUserTheme]).ok, false);
    assert.deepEqual(
      validateUserThemeName('Malam Jogja', [savedUserTheme], 'user_custom_1'),
      { ok: true, cleanName: 'Malam Jogja' }
    );
  });

  it('membangun patch Save As dan commit in-place edit secara deterministik', () => {
    const saveRes = commitSaveAsUserTheme(baseSettings, '  Senja Solo  ', 'dark', samplePalette);
    assert.equal(saveRes.ok, true);
    if (saveRes.ok) {
      assert.equal(saveRes.cleanName, 'Senja Solo');
      assert.equal(saveRes.patch.savedUserThemes?.length, 2);
    }

    const updatedPalette: CustomThemePalette = {
      ...samplePalette,
      candles: { ...samplePalette.candles, bullBody: '#22EE99' },
    };
    const editPatch = commitInPlaceUserThemeEdit(
      baseSettings,
      'user_custom_1',
      updatedPalette,
      true
    );
    const updatedTheme = editPatch.savedUserThemes?.find((t) => t.id === 'user_custom_1');
    assert.equal(updatedTheme?.palette.candles.bullBody, '#22EE99');
  });
});
