import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEFAULT_DRAWING_FONT_SIZE,
  DRAWING_FONT_SIZE_PRESETS,
  MIN_DRAWING_FONT_SIZE,
  MAX_DRAWING_FONT_SIZE,
  VELA_RENDERED_SIZE_PRESETS,
  PLATE_STYLE_DRAWING_TYPES,
  LABEL_PILL_DRAWING_TYPES,
  ALIGNMENT_CAPABLE_DRAWING_TYPES,
  applyOpacityToColor,
  clampDrawingFontSize,
  fontSizeToVelaSize,
  velaSizeToFontSize,
  normalizeDrawingText,
  normalizeDrawingTextForType,
  hasExplicitDrawingFontSize,
  isMetricDrawingType,
  mergeDrawingTextTemplateStyle,
  isTextCapableDrawingType,
  supportsStyleBackground,
  supportsAlignmentControls,
  supportsTextPill,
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

    // Payload dari Rust serde Option::None mengirim field bernilai null pada partial update;
    // nilai null harus dianggap tidak dikirim agar properti eksisting tidak terhapus atau berubah jadi 0.
    const fromRustPartialNulls = normalizeDrawingText(
      {
        value: null,
        fontSize: 20,
        size: null,
        color: null,
        bold: null,
        italic: null,
        hAlign: null,
        vAlign: null,
        backgroundColor: null,
        backgroundOpacity: null,
        borderColor: null,
        borderWidth: null,
      },
      existing
    );
    assert.equal(fromRustPartialNulls.value, 'Catatan Penting Trader');
    assert.equal(fromRustPartialNulls.fontSize, 20);
    assert.equal(fromRustPartialNulls.size, 'large');
    assert.equal(fromRustPartialNulls.color, '#FDE047');
    assert.equal(fromRustPartialNulls.bold, true);
    assert.equal(fromRustPartialNulls.italic, false);
    assert.equal(fromRustPartialNulls.hAlign, 'center');
    assert.equal(fromRustPartialNulls.vAlign, 'center');
    assert.equal(fromRustPartialNulls.backgroundColor, '#1E293B');
    assert.equal(fromRustPartialNulls.backgroundOpacity, 0.75);
    assert.equal(fromRustPartialNulls.borderColor, '#38BDF8');
    assert.equal(fromRustPartialNulls.borderWidth, 2);
  });

  it('4. menjaga nilai opacity 0..1 dan borderWidth >= 0 serta memisahkan plate-style dari text pill pada shape', () => {
    const t = normalizeDrawingText({
      value: 'Zona',
      backgroundColor: '#0EA5E9',
      backgroundOpacity: 1.5,
      borderColor: '#38BDF8',
      borderWidth: -2,
    });
    assert.equal(t.backgroundOpacity, 1);
    assert.equal(t.borderWidth, 0);

    // Shape seperti box/rotatedrect/circle/ellipse/triangle tidak boleh ditimpa style-nya oleh text pill
    for (const shapeType of ['box', 'rotatedrect', 'circle', 'ellipse', 'triangle']) {
      const shapePatch = resolveDrawingStylePatchFromText(shapeType, t, {
        lineColor: '#FFFFFF',
        fillColor: 'transparent',
      });
      assert.equal(shapePatch, null, `resolveDrawingStylePatchFromText harus null untuk ${shapeType}`);
    }

    // Tipe plate-style (callout, comment, note, pricenote, pricelabel, signpost) tetap memetakan fillColor/lineColor/lineWidth
    for (const plateType of ['callout', 'comment', 'note', 'pricenote', 'pricelabel', 'signpost']) {
      const plateStyle = resolveDrawingStylePatchFromText(
        plateType,
        normalizeDrawingText({
          value: 'Catatan',
          backgroundColor: '#0f172a',
          backgroundOpacity: 0.6,
          borderColor: '#ff69b4',
          borderWidth: 1.5,
        })
      );
      assert.equal(plateStyle?.fillColor, 'rgba(15, 23, 42, 0.6)', `fillColor ${plateType}`);
      assert.equal(plateStyle?.fillOpacity, 0.6, `fillOpacity ${plateType}`);
      assert.equal(plateStyle?.lineColor, '#ff69b4', `lineColor ${plateType}`);
      assert.equal(plateStyle?.lineWidth, 1.5, `lineWidth ${plateType}`);
    }

    const transparentNote = resolveDrawingStylePatchFromText(
      'note',
      normalizeDrawingText({ value: 'Hapus BG', backgroundColor: 'transparent' }),
      { fillColor: '#0EA5E9' }
    );
    assert.equal(transparentNote?.fillColor, 'transparent');

    assert.equal(applyOpacityToColor('#ff69b4', 0.5), 'rgba(255, 105, 180, 0.5)');
    assert.equal(applyOpacityToColor('#fff', 0.25), 'rgba(255, 255, 255, 0.25)');
    assert.equal(supportsStyleBackground('callout'), true);
    assert.equal(supportsStyleBackground('note'), true);
    assert.equal(supportsStyleBackground('box'), false);
    assert.equal(supportsStyleBackground('trendline'), false);
    assert.equal(supportsStyleBackground('text'), false);
    assert.equal(VELA_RENDERED_SIZE_PRESETS.length, 5);
  });

  it('4b. memverifikasi set dan helper PLATE_STYLE, LABEL_PILL, serta ALIGNMENT_CAPABLE', () => {
    assert.deepEqual(
      [...PLATE_STYLE_DRAWING_TYPES].sort(),
      ['callout', 'comment', 'note', 'pricelabel', 'pricenote', 'signpost']
    );
    assert.deepEqual(
      [...LABEL_PILL_DRAWING_TYPES].sort(),
      [
        'arrow', 'box', 'circle', 'crossline', 'datepricerange', 'disjointchannel', 'ellipse',
        'extendedline', 'fibchannel', 'fibextension', 'fibextensiontrend', 'fibfan', 'fibretracement',
        'flattopbottom', 'gannbox', 'gannsquare', 'hline', 'hray', 'infoline', 'parallelchannel',
        'ray', 'regressionchannel', 'rotatedrect', 'text', 'trendangle', 'trendline', 'triangle', 'vline',
      ]
    );
    assert.deepEqual(
      [...ALIGNMENT_CAPABLE_DRAWING_TYPES].sort(),
      [
        'arrow', 'box', 'circle', 'crossline', 'datepricerange', 'disjointchannel', 'ellipse',
        'extendedline', 'fibchannel', 'fibextension', 'fibextensiontrend', 'fibfan', 'fibretracement',
        'flattopbottom', 'gannbox', 'gannsquare', 'hline', 'hray', 'infoline', 'parallelchannel',
        'ray', 'regressionchannel', 'rotatedrect', 'trendangle', 'trendline', 'triangle', 'vline',
      ]
    );

    assert.equal(supportsAlignmentControls('box'), true);
    assert.equal(supportsAlignmentControls(' BOX '), true);
    assert.equal(supportsAlignmentControls('hline'), true);
    assert.equal(supportsAlignmentControls('trendline'), true);
    assert.equal(supportsAlignmentControls('text'), false);
    assert.equal(supportsAlignmentControls('callout'), false);
    assert.equal(supportsAlignmentControls(null), false);

    assert.equal(supportsTextPill('box'), true);
    assert.equal(supportsTextPill('text'), true);
    assert.equal(supportsTextPill(' HLINE '), true);
    assert.equal(supportsTextPill('callout'), false);
    assert.equal(supportsTextPill('note'), false);
    assert.equal(supportsTextPill(''), false);
    assert.equal(supportsTextPill(undefined), false);
  });

  it('5. mergeDrawingTextTemplateStyle menerapkan value template non-kosong dan menjaga value eksisting bila template kosong', () => {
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
    assert.equal(withExisting.value, 'OB 1H');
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

    // Bila template tidak membawa value (hanya tipografi), teks eksisting tetap aman
    const styleOnlyTpl = mergeDrawingTextTemplateStyle(
      { ...tplText, value: '   ' },
      { value: 'Catatan Manual User', size: 'small' }
    );
    assert.equal(styleOnlyTpl.value, 'Catatan Manual User');
    assert.equal(styleOnlyTpl.fontSize, 20);

    const withoutExisting = mergeDrawingTextTemplateStyle(tplText, { value: '   ', size: 'normal' });
    assert.equal(withoutExisting.value, 'OB 1H');
    assert.equal(withoutExisting.fontSize, 20);
    assert.equal(withoutExisting.bold, true);

    // Template parsial (hanya value) tidak boleh menimpa gaya eksisting
    const partialTpl = mergeDrawingTextTemplateStyle(
      { value: 'SL' },
      { value: 'Lama', fontSize: 28, color: '#EF4444', bold: true, hAlign: 'right', vAlign: 'bottom' }
    );
    assert.equal(partialTpl.value, 'SL');
    assert.equal(partialTpl.fontSize, 28);
    assert.equal(partialTpl.color, '#EF4444');
    assert.equal(partialTpl.bold, true);
    assert.equal(partialTpl.hAlign, 'right');
    assert.equal(partialTpl.vAlign, 'bottom');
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

  it('7. mendukung defaultFontSize kustom tanpa menimpa override eksplisit', () => {
    // String mentah dan objek tanpa fontSize/size memakai defaultFontSize yang diteruskan
    const fromString = normalizeDrawingText('OB 4H Bear', undefined, 15);
    assert.equal(fromString.value, 'OB 4H Bear');
    assert.equal(fromString.fontSize, 15);
    assert.equal(fromString.size, 'normal');

    const fromNull = normalizeDrawingText(null, undefined, 16);
    assert.equal(fromNull.fontSize, 16);
    assert.equal(fromNull.size, 'large');

    // Clamp tetap aktif untuk defaultFontSize di luar rentang 8-48px
    assert.equal(normalizeDrawingText('Mini', undefined, 4).fontSize, MIN_DRAWING_FONT_SIZE);
    assert.equal(normalizeDrawingText('Jumbo', undefined, 90).fontSize, MAX_DRAWING_FONT_SIZE);

    // Existing tanpa fontSize/size eksplisit ikut memakai defaultFontSize
    const fromUnsetExisting = normalizeDrawingText(
      { value: 'Diperbarui' },
      { value: 'Awal', hAlign: 'center' },
      15
    );
    assert.equal(fromUnsetExisting.value, 'Diperbarui');
    assert.equal(fromUnsetExisting.fontSize, 15);
    assert.equal(fromUnsetExisting.size, 'normal');
    assert.equal(fromUnsetExisting.hAlign, 'center');

    // Override eksplisit pada raw maupun existing tetap menang atas defaultFontSize
    const explicitRaw = normalizeDrawingText({ value: 'Judul', fontSize: 20 }, undefined, 11);
    assert.equal(explicitRaw.fontSize, 20);
    assert.equal(explicitRaw.size, 'large');

    const explicitExisting = normalizeDrawingText(
      { value: 'Label Tetap' },
      { value: 'Lama', fontSize: 14, size: 'normal' },
      11
    );
    assert.equal(explicitExisting.fontSize, 14);
    assert.equal(explicitExisting.size, 'normal');

    const explicitSizeEnum = normalizeDrawingText(
      { value: 'Enum Tetap' },
      { value: 'Lama', size: 'large' },
      11
    );
    assert.equal(explicitSizeEnum.fontSize, 18);
    assert.equal(explicitSizeEnum.size, 'large');
  });

  it('8. membiarkan fontSize/size undefined pada objek metrik tanpa override eksplisit', () => {
    for (const metricType of [
      'position',
      'longposition',
      'shortposition',
      'datepricerange',
      'pricenote',
      'pricelabel',
      ' LongPosition ',
    ]) {
      assert.equal(isMetricDrawingType(metricType), true, `${metricType} harus dianggap objek metrik`);
      const metricText = normalizeDrawingTextForType(metricType, { value: 'Catatan Setup', bold: true }, undefined, 15);
      assert.equal(metricText.value, 'Catatan Setup');
      assert.equal(metricText.bold, true);
      assert.equal(metricText.fontSize, undefined, `${metricType} tanpa override tidak boleh mengunci fontSize`);
      assert.equal(metricText.size, undefined, `${metricType} tanpa override tidak boleh mengunci size`);
      assert.equal('fontSize' in metricText, false);
      assert.equal('size' in metricText, false);
    }

    assert.equal(isMetricDrawingType('box'), false);
    assert.equal(isMetricDrawingType('hline'), false);
    assert.equal(isMetricDrawingType('text'), false);
    assert.equal(isMetricDrawingType(null), false);

    // hasExplicitDrawingFontSize mendeteksi override fontSize/size nyata dan mengabaikan 'auto' atau kosong
    assert.equal(hasExplicitDrawingFontSize(undefined), false);
    assert.equal(hasExplicitDrawingFontSize('Catatan polos'), false);
    assert.equal(hasExplicitDrawingFontSize({ value: 'Catatan' }), false);
    assert.equal(hasExplicitDrawingFontSize({ value: 'Catatan', size: 'auto' }), false);
    assert.equal(hasExplicitDrawingFontSize({ value: 'Catatan', fontSize: 16 }), true);
    assert.equal(hasExplicitDrawingFontSize({ value: 'Catatan', fontSize: '18px' }), true);
    assert.equal(hasExplicitDrawingFontSize({ value: 'Catatan', size: 20 }), true);
    assert.equal(hasExplicitDrawingFontSize({ value: 'Catatan', size: 'large' }), true);

    // Override eksplisit pada objek metrik tetap dihormati (baik pada raw maupun existing)
    const metricOverride = normalizeDrawingTextForType('position', { fontSize: 18 }, { value: 'TP1' }, 12);
    assert.equal(metricOverride.value, 'TP1');
    assert.equal(metricOverride.fontSize, 18);
    assert.equal(metricOverride.size, 'large');

    const metricPreservedOverride = normalizeDrawingTextForType(
      'datepricerange',
      { value: 'Range Baru' },
      { value: 'Range Lama', fontSize: 16, size: 'large' },
      11
    );
    assert.equal(metricPreservedOverride.fontSize, 16);
    assert.equal(metricPreservedOverride.size, 'large');

    // Teks manual (non-metrik) selalu mengisi defaultFontSize saat belum diset
    const manualText = normalizeDrawingTextForType('box', { value: 'OB Demand' }, undefined, 15);
    assert.equal(manualText.value, 'OB Demand');
    assert.equal(manualText.fontSize, 15);
    assert.equal(manualText.size, 'normal');
  });

  it('9. Chart.svelte meneruskan defaultFontSize={fontSize} ke DrawingTextPopover dan popover membedakan manual vs metrik', () => {
    const chartSrc = readFileSync(resolve(process.cwd(), 'src/lib/components/Chart.svelte'), 'utf8');
    const popoverSrc = readFileSync(resolve(process.cwd(), 'src/lib/components/DrawingTextPopover.svelte'), 'utf8');

    const popoverTagMatch = chartSrc.match(/<DrawingTextPopover[\s\S]*?\/>/);
    assert.ok(popoverTagMatch, 'Chart.svelte harus merender <DrawingTextPopover ... />');
    assert.match(popoverTagMatch[0], /defaultFontSize=\{fontSize\}/);

    assert.match(popoverSrc, /defaultFontSize\?:\s*number/);
    assert.match(popoverSrc, /isMetricDrawingType\(drawing\?\.type\)/);
    assert.match(popoverSrc, /hasExplicitDrawingFontSize\(drawing\?\.text\)/);
    assert.match(popoverSrc, /fontSize:\s*effectiveDefaultFontSize/);
  });
});
