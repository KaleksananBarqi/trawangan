import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clonePlainData,
  cloneDrawingSnapshot,
  cloneDrawingForDuplicate,
} from '../src/lib/services/drawingSnapshot';

describe('DrawingSnapshot — kloning objek drawing tanpa JSON.parse(JSON.stringify)', () => {
  it('clonePlainData mengkloning primitif, array, dan nested object secara independen', () => {
    assert.equal(clonePlainData(undefined), undefined);
    assert.equal(clonePlainData(null), null);
    assert.equal(clonePlainData(42), 42);
    assert.equal(clonePlainData('trendline'), 'trendline');

    const source = {
      color: '#22c55e',
      stops: [0.236, 0.618],
      nested: { label: 'Entry', enabled: true, tags: ['smc', 'ob'] },
    };
    const cloned = clonePlainData(source);

    assert.deepEqual(cloned, source);
    assert.notEqual(cloned, source);
    assert.notEqual(cloned.stops, source.stops);
    assert.notEqual(cloned.nested, source.nested);
    assert.notEqual(cloned.nested.tags, source.nested.tags);

    cloned.nested.tags.push('mutated');
    cloned.stops[0] = 0.5;
    assert.deepEqual(source.nested.tags, ['smc', 'ob']);
    assert.equal(source.stops[0], 0.236);
  });

  it('clonePlainData aman terhadap circular reference', () => {
    const node: Record<string, unknown> = { name: 'root' };
    node.self = node;
    const cloned = clonePlainData(node);

    assert.notEqual(cloned, node);
    assert.equal(cloned.name, 'root');
    assert.equal(cloned.self, cloned);
  });

  it('cloneDrawingSnapshot mengisolasi seluruh pohon properti drawing dari sumber', () => {
    const source = {
      id: 'draw_1',
      type: 'trendline',
      anchors: [{ time: 1000, price: 50000 }],
      style: { stroke: '#fff', dash: [4, 2] },
      text: { value: 'Support', font: { size: 12 } },
      metadata: { planId: 'plan_99', exchange: 'BINANCE', extra: { note: 'A' } },
    };

    const snapshot = cloneDrawingSnapshot(source);
    assert.deepEqual(snapshot, source);
    assert.notEqual(snapshot.anchors[0], source.anchors[0]);
    assert.notEqual(snapshot.style.dash, source.style.dash);
    assert.notEqual(snapshot.text.font, source.text.font);
    assert.notEqual(snapshot.metadata.extra, source.metadata.extra);

    snapshot.metadata.planId = 'plan_mutated';
    snapshot.style.dash[0] = 9;
    assert.equal(source.metadata.planId, 'plan_99');
    assert.equal(source.style.dash[0], 4);
  });

  it('cloneDrawingForDuplicate menyetel id baru, offset piksel, dan mengosongkan metadata.planId tanpa mutasi sumber', () => {
    const source = {
      id: 'draw_orig',
      type: 'long_position',
      x1: 10,
      y1: 20,
      x2: 30,
      y2: 40,
      x: 15,
      y: 25,
      anchors: [{ time: 100, price: 50000 }],
      points: [{ x: 1, y: 2 }],
      style: { fill: 'rgba(0,255,0,0.2)', borders: { width: 2 } },
      text: { value: 'TP1', styles: { bold: true } },
      metadata: { planId: 'plan_abc', exchange: 'BYBIT', targets: [51000, 52000] },
    };

    const clonedAnchors = [{ time: 100, price: 49900 }];
    const clonedPoints = [{ x: 17, y: 18 }];
    const dup = cloneDrawingForDuplicate(source, {
      newId: 'draw_dup',
      pixelOffset: 16,
      clonedAnchors,
      clonedPoints,
    });

    assert.equal(dup.id, 'draw_dup');
    assert.equal(dup.x1, 26);
    assert.equal(dup.y1, 36);
    assert.equal(dup.x2, 46);
    assert.equal(dup.y2, 56);
    assert.equal(dup.x, 31);
    assert.equal(dup.y, 41);
    assert.equal(dup.anchors, clonedAnchors);
    assert.equal(dup.points, clonedPoints);
    assert.equal(dup.metadata.planId, undefined);
    assert.equal(dup.metadata.exchange, 'BYBIT');
    assert.deepEqual(dup.metadata.targets, [51000, 52000]);

    // Mutasi hasil duplikasi tidak memengaruhi sumber
    dup.style.borders.width = 5;
    dup.text.styles.bold = false;
    dup.metadata.targets.push(53000);

    assert.equal(source.metadata.planId, 'plan_abc');
    assert.equal(source.style.borders.width, 2);
    assert.equal(source.text.styles.bold, true);
    assert.deepEqual(source.metadata.targets, [51000, 52000]);
  });

  it('cloneDrawingForDuplicate menjaga style/text/metadata tetap undefined jika sumber tidak memilikinya', () => {
    const source = {
      id: 'draw_min',
      type: 'hline',
      anchors: [{ time: 1, price: 10 }],
    };

    const dup = cloneDrawingForDuplicate(source, {
      newId: 'draw_min_2',
      pixelOffset: 10,
      clonedAnchors: [{ time: 1, price: 9 }],
    });

    assert.equal(dup.id, 'draw_min_2');
    assert.equal((dup as Record<string, unknown>).style, undefined);
    assert.equal((dup as Record<string, unknown>).text, undefined);
    assert.equal((dup as Record<string, unknown>).metadata, undefined);
    assert.equal('points' in dup, false);
  });
});
