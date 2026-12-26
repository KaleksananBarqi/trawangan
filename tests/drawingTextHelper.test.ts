import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DRAWING_FONT_SIZE,
  DRAWING_FONT_SIZE_PRESETS,
  MIN_DRAWING_FONT_SIZE,
  MAX_DRAWING_FONT_SIZE,
  VELA_RENDERED_SIZE_PRESETS,
  applyOpacityToColor,
  clampDrawingFontSize,
  fontSizeToVelaSize,
  velaSizeToFontSize,
  normalizeDrawingText,
  mergeDrawingTextTemplateStyle,
  isTextCapableDrawingType,
  supportsStyleBackground,
  resolveDrawingStylePatchFromText,
} from '../src/lib/services/drawingTextHelper';

describe('WS4: drawingTextHelper (kontrak tipografi terpadu)', () => {
  it('1. memetakan fontSize (8-48px) ke enum Vela valid dan sebaliknya', () => {
    assert.deepEqual([...DRAWING_FONT_SIZE_PRESETS], [10, 12, 14, 16, 20, 24, 32, 48]);
    assert.equal(clampDrawingFontSize(4), MIN_DRAWING_FONT_SIZE);
    assert.equal(clampDrawingFontSize(99), MAX_DRAWING_FONT_SIZE);
    assert.equal(clampDrawingFontSize(Number.NaN), DEFAULT_DRAWING_FONT_SIZE);

    assert.equal(fontSizeToVelaSize(8), 'tiny');
    assert.equal(fontSizeToVelaSize(10), 'tiny');
    assert.equal(fontSizeToVelaSize(11), 'small');
    assert.equal(fontSizeToVelaSize(12), 'small');
    assert.equal(fontSizeToVelaSize(14), 'normal');
    assert.equal(fontSizeToVelaSize(15), 'normal');
    assert.equal(fontSizeToVelaSize(16), 'large');
    assert.equal(fontSizeToVelaSize(20), 'large');
    assert.equal(fontSizeToVelaSize(21), 'huge');
    assert.equal(fontSizeToVelaSize(48), 'huge');

    assert.equal(velaSizeToFontSize('tiny'), 10);
    assert.equal(velaSizeToFontSize('small'), 12);
    assert.equal(velaSizeToFontSize('normal'), 14);
    assert.equal(velaSizeToFontSize('large'), 18);
    assert.equal(velaSizeToFontSize('huge'), 28);
    assert.equal(velaSizeToFontSize('auto'), DEFAULT_DRAWING_FONT_SIZE);
  });

  it('2. menormalisasi input string dan key legacy (content, halign, valign: middle, align)', () => {
    const fromString = normalizeDrawingText('Breakout H4');
    assert.equal(fromString.value, 'Breakout H4');
    assert.equal(fromString.fontSize, DEFAULT_DRAWING_FONT_SIZE);
    assert.equal(fromString.size, 'small');
    assert.equal(fromString.hAlign, 'left');
    assert.equal(fromString.vAlign, 'top');
    assert.equal('content' in fromString, false);

    const fromLegacy = normalizeDrawingText({
      content: 'OB Demand',
      halign: 'CENTER',
      valign: 'middle',
      align: 'right',
      size: 24,
      bold: true,
    });
    assert.equal(fromLegacy.value, 'OB Demand');
    assert.equal(fromLegacy.hAlign, 'center');
    assert.equal(fromLegacy.vAlign, 'center');
    assert.equal(fromLegacy.fontSize, 24);
    assert.equal(fromLegacy.size, 'huge');
    assert.equal(fromLegacy.bold, true);
    assert.equal('halign' in fromLegacy, false);
    assert.equal('valign' in fromLegacy, false);
    assert.equal('align' in fromLegacy, false);
    assert.equal('content' in fromLegacy, false);

    const fromAlignOnly = normalizeDrawingText({
      value: 'Ratakan Tengah',
      align: 'center',
      size: '32px',
    });
    assert.equal(fromAlignOnly.hAlign, 'center');
    assert.equal(fromAlignOnly.fontSize, 32);
    assert.equal(fromAlignOnly.size, 'huge');
  });

  it('3. melakukan partial merge aman tanpa menghapus value atau properti eksisting', () => {
    const existing = normalizeDrawingText({
      value: 'Catatan Penting Trader',
      fontSize: 16,
      color: '#FDE047',
      bold: true,
      italic: false,
      hAlign: 'center',
      vAlign: 'center',
      backgroundColor: '#1E293B',
      backgroundOpacity: 0.75,
      borderColor: '#38BDF8',
      borderWidth: 2,
    });

    const resized = normalizeDrawingText({ fontSize: 28 }, existing);
    assert.equal(resized.value, 'Catatan Penting Trader');
    assert.equal(resized.fontSize, 28);
    assert.equal(resized.size, 'huge');
    assert.equal(resized.color, '#FDE047');
    assert.equal(resized.bold, true);
    assert.equal(resized.italic, false);
    assert.equal(resized.hAlign, 'center');
    assert.equal(resized.vAlign, 'center');
    assert.equal(resized.backgroundColor, '#1E293B');
    assert.equal(resized.backgroundOpacity, 0.75);
    assert.equal(resized.borderColor, '#38BDF8');
    assert.equal(resized.borderWidth, 2);

    const toggledItalic = normalizeDrawingText({ italic: true }, resized);
    assert.equal(toggledItalic.value, 'Catatan Penting Trader');
    assert.equal(toggledItalic.italic, true);
    assert.equal(toggledItalic.fontSize, 28);

    const enumOnly = normalizeDrawingText({ size: 'tiny' }, toggledItalic);
    assert.equal(enumOnly.size, 'tiny');
    assert.equal(enumOnly.fontSize, 10);
    assert.equal(enumOnly.value, 'Catatan Penting Trader');

    const clearedBg = normalizeDrawingText({ backgroundColor: '' }, toggledItalic);
    assert.equal(clearedBg.backgroundColor, undefined);
    assert.equal(clearedBg.value, 'Catatan Penting Trader');
  });

  it('4. menjaga nilai opacity 0..1 dan borderWidth >= 0 serta memetakan style box opt-in', () => {
    const t = normalizeDrawingText({
      value: 'Zona',
      backgroundColor: '#0EA5E9',
      backgroundOpacity: 1.5,
      borderColor: '#38BDF8',
      borderWidth: -2,
    });
    assert.equal(t.backgroundOpacity, 1);
    assert.equal(t.borderWidth, 0);

    const boxStyle = resolveDrawingStylePatchFromText('box', t, { lineColor: '#FFFFFF', fillColor: 'transparent' });
    assert.equal(boxStyle?.fillColor, '#0EA5E9');
    assert.equal(boxStyle?.fillOpacity, 1);
    assert.equal(boxStyle?.lineColor, '#38BDF8');

    // Callout juga wajib menerima rgba fillColor + lineWidth agar opasitas & border ter-render di Vela
    const calloutStyle = resolveDrawingStylePatchFromText(
      'callout',
      normalizeDrawingText({
        value: 'Catatan',
        backgroundColor: '#0f172a',
        backgroundOpacity: 0.6,
        borderColor: '#ff69b4',
        borderWidth: 1.5,
      })
    );
    assert.equal(calloutStyle?.fillColor, 'rgba(15, 23, 42, 0.6)');
    assert.equal(calloutStyle?.fillOpacity, 0.6);
    assert.equal(calloutStyle?.lineColor, '#ff69b4');
    assert.equal(calloutStyle?.lineWidth, 1.5);

    assert.equal(applyOpacityToColor('#ff69b4', 0.5), 'rgba(255, 105, 180, 0.5)');
    assert.equal(applyOpacityToColor('#fff', 0.25), 'rgba(255, 255, 255, 0.25)');
    assert.equal(supportsStyleBackground('callout'), true);
    assert.equal(supportsStyleBackground('box'), true);
    assert.equal(supportsStyleBackground('trendline'), false);
    assert.equal(supportsStyleBackground('text'), false);
    assert.equal(VELA_RENDERED_SIZE_PRESETS.length, 5);

    const defaultBoxText = normalizeDrawingText({ value: 'Kotak Transparan' });
    const noOverride = resolveDrawingStylePatchFromText('box', defaultBoxText, { fillColor: 'transparent' });
    assert.equal(noOverride, null);

    const transparentBgText = normalizeDrawingText({ value: 'Hapus BG', backgroundColor: 'transparent' });
    const clearOverride = resolveDrawingStylePatchFromText('box', transparentBgText, { fillColor: '#0EA5E9' });
    assert.equal(clearOverride?.fillColor, 'transparent');
  });

  it('5. mergeDrawingTextTemplateStyle menjaga value eksisting non-kosong dan mengisi saat kosong', () => {
    const tplText = {
      value: 'OB 1H',
      fontSize: 20,
      size: 'large',
      color: '#FFFFFF',
      bold: true,
      italic: true,
      hAlign: 'center',
      vAlign: 'center',
      backgroundColor: '#3B82F6',
      backgroundOpacity: 0.4,
      borderColor: '#93C5FD',
      borderWidth: 1,
    };

    const withExisting = mergeDrawingTextTemplateStyle(tplText, {
      value: 'Catatan Manual User',
      size: 'small',
      hAlign: 'left',
      vAlign: 'top',
    });
    assert.equal(withExisting.value, 'Catatan Manual User');
    assert.equal(withExisting.fontSize, 20);
    assert.equal(withExisting.size, 'large');
    assert.equal(withExisting.bold, true);
    assert.equal(withExisting.italic, true);
    assert.equal(withExisting.color, '#FFFFFF');
    assert.equal(withExisting.hAlign, 'center');
    assert.equal(withExisting.vAlign, 'center');
    assert.equal(withExisting.backgroundColor, '#3B82F6');
    assert.equal(withExisting.backgroundOpacity, 0.4);
    assert.equal(withExisting.borderColor, '#93C5FD');
    assert.equal(withExisting.borderWidth, 1);

    const withoutExisting = mergeDrawingTextTemplateStyle(tplText, { value: '   ', size: 'normal' });
    assert.equal(withoutExisting.value, 'OB 1H');
    assert.equal(withoutExisting.fontSize, 20);
    assert.equal(withoutExisting.bold, true);
  });

  it('6. mengenali seluruh tipe drawing ber-teks secara akurat', () => {
    for (const t of [
      'text', 'note', 'pricenote', 'comment', 'callout', 'pricelabel', 'signpost',
      'trendline', 'ray', 'hline', 'vline', 'hray', 'extendedline',
      'box', 'parallelchannel', 'fibretracement', 'fibextension',
    ]) {
      assert.equal(isTextCapableDrawingType(t), true, `Tipe ${t} harus mendukung teks`);
    }
    assert.equal(isTextCapableDrawingType('freehand'), false);
    assert.equal(isTextCapableDrawingType('highlighter'), false);
    assert.equal(isTextCapableDrawingType(''), false);
    assert.equal(isTextCapableDrawingType(null), false);
  });
});
