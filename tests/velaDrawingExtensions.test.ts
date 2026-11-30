import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDrawing, deserializeDrawing } from '@luxalgo/vela';
import {
  computeFibDiagonalSegment,
  computeParallelChannelMidline,
  ensureVelaDrawingExtensionsRegistered,
} from '../src/lib/services/velaDrawingExtensions';
import { buildPatchFromTemplate } from '../src/lib/services/drawingTemplateService';

describe('Vela Drawing Extensions (#267 Fibo Diagonal & #268 Parallel Channel 0.5)', () => {
  ensureVelaDrawingExtensionsRegistered();

  const mockProj = {
    xOf: (time: number) => time,
    yOf: (price: number) => 1000 - price,
  };

  it('1. #267 FibRetracement baru memiliki default showTrendline=true, toggle di schema(), dan round-trip props', () => {
    const fib: any = createDrawing('fibretracement', {
      paneId: 'price',
      anchors: [
        { time: 100, price: 200 },
        { time: 300, price: 400 },
      ],
    });
    assert.ok(fib, 'createDrawing(fibretracement) harus berhasil');
    assert.strictEqual(fib.showTrendline, true);

    const fields = fib.schema().fields;
    const field = fields.find((f: any) => f.path === 'showTrendline');
    assert.ok(field, 'schema() harus memuat toggle showTrendline');
    assert.strictEqual(field.kind, 'boolean');

    // Segmen diagonal dari p1 ke p2
    assert.deepStrictEqual(computeFibDiagonalSegment(fib, mockProj), [100, 800, 300, 600]);

    // Matikan showTrendline -> segmen null & tersimpan di serialize/deserialize
    fib.showTrendline = false;
    assert.strictEqual(computeFibDiagonalSegment(fib, mockProj), null);

    const serialized = fib.serialize();
    assert.strictEqual(serialized.props.showTrendline, false);

    const restored: any = deserializeDrawing(serialized);
    assert.strictEqual(restored.showTrendline, false);
    assert.strictEqual(computeFibDiagonalSegment(restored, mockProj), null);

    // Backward compatibility: dokumen lama tanpa field showTrendline -> default true
    const legacyDoc = { ...serialized, props: { ...serialized.props } };
    delete legacyDoc.props.showTrendline;
    const legacyRestored: any = deserializeDrawing(legacyDoc);
    assert.strictEqual(legacyRestored.showTrendline, true);
    assert.deepStrictEqual(computeFibDiagonalSegment(legacyRestored, mockProj), [100, 800, 300, 600]);
  });

  it('2. #268 ParallelChannel baru memiliki default showMidline=true, toggle di schema(), dan geometri midline 0.5 akurat', () => {
    const ch: any = createDrawing('parallelchannel', {
      paneId: 'price',
      anchors: [
        { time: 100, price: 200 },
        { time: 300, price: 300 },
        { time: 200, price: 350 }, // midpoint baseline = 250 -> offset = +100 -> halfOffset = +50
      ],
    });
    assert.ok(ch, 'createDrawing(parallelchannel) harus berhasil');
    assert.strictEqual(ch.showMidline, true);

    const fields = ch.schema().fields;
    const field = fields.find((f: any) => f.path === 'showMidline');
    assert.ok(field, 'schema() harus memuat toggle showMidline');
    assert.strictEqual(field.kind, 'boolean');

    // Midline: (100, 200+50=250 -> y=750) ke (300, 300+50=350 -> y=650)
    assert.deepStrictEqual(computeParallelChannelMidline(ch, mockProj), [100, 750, 300, 650]);

    // Matikan showMidline -> null & tersimpan di serialize/deserialize
    ch.showMidline = false;
    assert.strictEqual(computeParallelChannelMidline(ch, mockProj), null);

    const serialized = ch.serialize();
    assert.strictEqual(serialized.props.showMidline, false);

    const restored: any = deserializeDrawing(serialized);
    assert.strictEqual(restored.showMidline, false);

    // Backward compatibility: dokumen lama tanpa field showMidline -> default true
    const legacyDoc = { ...serialized, props: { ...serialized.props } };
    delete legacyDoc.props.showMidline;
    const legacyRestored: any = deserializeDrawing(legacyDoc);
    assert.strictEqual(legacyRestored.showMidline, true);
    assert.deepStrictEqual(computeParallelChannelMidline(legacyRestored, mockProj), [100, 750, 300, 650]);
  });

  it('3. Integrasi Drawing Templates (#246) menyimpan dan memulihkan showTrendline & showMidline', () => {
    const fib: any = createDrawing('fibretracement', {
      paneId: 'price',
      anchors: [
        { time: 100, price: 100 },
        { time: 200, price: 200 },
      ],
    });
    fib.showTrendline = false;
    const fibDoc = fib.serialize();
    assert.strictEqual(fibDoc.props?.showTrendline, false);

    const fibPatch = buildPatchFromTemplate({
      id: 'tpl_fib',
      toolType: 'fibretracement',
      name: 'Clean Fib',
      style: fibDoc.style,
      text: null,
      props: fibDoc.props,
      includeText: false,
      isDefault: false,
      createdAt: 1,
      updatedAt: 1,
    });
    assert.strictEqual(fibPatch.props?.showTrendline, false);

    const ch: any = createDrawing('parallelchannel', {
      paneId: 'price',
      anchors: [
        { time: 100, price: 100 },
        { time: 200, price: 200 },
        { time: 150, price: 250 },
      ],
    });
    ch.showMidline = false;
    const chDoc = ch.serialize();
    assert.strictEqual(chDoc.props?.showMidline, false);

    const chPatch = buildPatchFromTemplate({
      id: 'tpl_ch',
      toolType: 'parallelchannel',
      name: 'No Midline Channel',
      style: chDoc.style,
      text: null,
      props: chDoc.props,
      includeText: false,
      isDefault: false,
      createdAt: 1,
      updatedAt: 1,
    });
    assert.strictEqual(chPatch.props?.showMidline, false);
  });
});
