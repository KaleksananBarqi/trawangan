import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { InMemoryLocalStorageAdapter } from '../src/lib/services/persistence/inMemoryLocalStorageAdapter';
import { TauriSqliteAdapter, type TauriInvokeFn } from '../src/lib/services/persistence/tauriSqliteAdapter';
import { PersistenceService } from '../src/lib/services/persistence';
import {
  DrawingTemplateService,
  buildPatchFromTemplate,
  hasDrawingText,
} from '../src/lib/services/drawingTemplateService';
import { ChartDrawingController } from '../src/lib/services/chartDrawingController';

describe('Issue #246 & #240: Drawing Templates Persistence, Domain Service & Controller Integration', () => {
  it('1. TauriSqliteAdapter memetakan IPC SQLite drawing_templates secara persisten & fail-loud', async () => {
    const calls: Array<{ cmd: string; args: unknown }> = [];
    const mockInvoke: TauriInvokeFn = (async (cmd: string, args?: unknown) => {
      calls.push({ cmd, args });
      if (cmd === 'list_drawing_templates') {
        return [
          {
            id: 'tpl-1',
            tool_type: 'box',
            name: 'OB 1H',
            style_json: JSON.stringify({ lineColor: '#FF69B4', lineWidth: 2, lineStyle: 'solid', fillColor: '#FF69B4', fillOpacity: 0.15 }),
            text_json: JSON.stringify({ value: 'OB 1H', size: 'small', hAlign: 'center', vAlign: 'center' }),
            props_json: JSON.stringify({ extendRight: true }),
            include_text: true,
            is_default: true,
            created_at: 1000,
            updated_at: 2000,
          },
        ];
      }
      return undefined;
    }) as TauriInvokeFn;

    const adapter = new TauriSqliteAdapter(mockInvoke);
    const list = await adapter.listDrawingTemplates('box');
    assert.equal(list.length, 1);
    assert.equal(list[0].toolType, 'box');
    assert.equal(list[0].name, 'OB 1H');
    assert.equal(list[0].includeText, true);
    assert.equal(list[0].isDefault, true);
    assert.equal(list[0].style.lineColor, '#FF69B4');
    assert.equal(list[0].text?.value, 'OB 1H');
    assert.deepEqual(list[0].props, { extendRight: true });

    await adapter.upsertDrawingTemplate(list[0]);
    await adapter.setDefaultDrawingTemplate('box', 'tpl-1');
    await adapter.deleteDrawingTemplate('tpl-1');

    assert.equal(calls[0].cmd, 'list_drawing_templates');
    assert.deepEqual(calls[0].args, { toolType: 'box' });
    assert.equal(calls[1].cmd, 'upsert_drawing_template');
    assert.equal(calls[2].cmd, 'set_default_drawing_template');
    assert.deepEqual(calls[2].args, { toolType: 'box', templateId: 'tpl-1' });
    assert.equal(calls[3].cmd, 'delete_drawing_template');
    assert.deepEqual(calls[3].args, { id: 'tpl-1' });

    const failingAdapter = new TauriSqliteAdapter((async () => {
      throw new Error('SQLITE_ERROR');
    }) as TauriInvokeFn);
    await assert.rejects(() => failingAdapter.listDrawingTemplates(), /SQLITE_ERROR/);
  });

  it('2. InMemoryLocalStorageAdapter menjaga aturan maksimal 1 default per toolType', async () => {
    const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    await adapter.upsertDrawingTemplate({
      id: 'b1',
      toolType: 'box',
      name: 'OB 1H',
      style: { lineColor: '#FF69B4', lineWidth: 1, lineStyle: 'solid' },
      text: { value: 'OB 1H', size: 'small', hAlign: 'center', vAlign: 'center' },
      props: null,
      includeText: true,
      isDefault: true,
      createdAt: 100,
      updatedAt: 100,
    });
    await adapter.upsertDrawingTemplate({
      id: 'b2',
      toolType: 'box',
      name: 'FVG',
      style: { lineColor: '#00FF88', lineWidth: 1, lineStyle: 'dashed' },
      text: null,
      props: null,
      includeText: false,
      isDefault: true,
      createdAt: 200,
      updatedAt: 200,
    });
    await adapter.upsertDrawingTemplate({
      id: 'h1',
      toolType: 'hline',
      name: 'Major Resistance',
      style: { lineColor: '#EF4444', lineWidth: 2, lineStyle: 'solid' },
      text: { value: 'Major Resistance', size: 'normal', hAlign: 'right', vAlign: 'top' },
      props: null,
      includeText: true,
      isDefault: true,
      createdAt: 300,
      updatedAt: 300,
    });

    const boxes = await adapter.listDrawingTemplates('box');
    assert.equal(boxes.filter((t) => t.isDefault).length, 1);
    assert.equal(boxes.find((t) => t.isDefault)?.id, 'b2');

    const hlines = await adapter.listDrawingTemplates('hline');
    assert.equal(hlines.find((t) => t.isDefault)?.id, 'h1');

    await adapter.setDefaultDrawingTemplate('box', 'b1');
    const boxesAfter = await adapter.listDrawingTemplates('box');
    assert.equal(boxesAfter.find((t) => t.isDefault)?.id, 'b1');
    assert.equal(boxesAfter.find((t) => t.id === 'b2')?.isDefault, false);
  });

  it('3. Save Template: default includeText ON jika drawing punya teks & OFF jika kosong, plus menyimpan style/text/props', async () => {
    const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    const persistence = new PersistenceService(adapter);
    await persistence.bootstrap();
    const svc = new DrawingTemplateService(persistence);
    await svc.hydrate();

    const boxWithLabel = {
      id: 'dw-1',
      type: 'box',
      style: { lineColor: '#38BDF8', lineWidth: 2, lineStyle: 'solid', fillColor: '#38BDF8', fillOpacity: 0.12 },
      text: { value: 'OB 1H', color: '#FFFFFF', size: 'small', hAlign: 'center', vAlign: 'center', bold: true },
      props: { extendRight: true },
    };
    assert.equal(hasDrawingText(boxWithLabel), true);

    const savedBox = await svc.saveTemplateFromDrawing(boxWithLabel, 'Order Block 1H');
    assert.equal(savedBox.includeText, true);
    assert.equal(savedBox.text?.value, 'OB 1H');
    assert.equal(savedBox.text?.bold, true);
    assert.deepEqual(savedBox.props, { extendRight: true });

    const fibWithoutText = {
      id: 'dw-2',
      type: 'fibretracement',
      style: { lineColor: '#FBBF24', lineWidth: 1, lineStyle: 'solid' },
      props: { levels: [0, 0.5, 0.618, 0.786, 1], reverse: false },
    };
    assert.equal(hasDrawingText(fibWithoutText), false);

    const savedFib = await svc.saveTemplateFromDrawing(fibWithoutText, 'OTE Setup');
    assert.equal(savedFib.includeText, false);
    assert.equal(savedFib.text, null);
    assert.deepEqual(savedFib.props, { levels: [0, 0.5, 0.618, 0.786, 1], reverse: false });
  });

  it('4. buildPatchFromTemplate: includeText false TIDAK menyertakan teks; includeText true menerapkan gaya tipografi tanpa menimpa value eksisting (kecuali kosong)', () => {
    const manualDrawing = {
      id: 'dw-10',
      type: 'hline',
      style: { lineColor: '#FFFFFF', lineWidth: 1, lineStyle: 'solid' },
      text: { value: 'Catatan Manual Penting', color: '#FFFFFF', size: 'normal', hAlign: 'left', vAlign: 'top' },
    };

    const styleOnlyTemplate = {
      id: 'tpl-style',
      toolType: 'hline',
      name: 'Merah Putus',
      style: { lineColor: '#FF3B69', lineWidth: 2, lineStyle: 'dashed' },
      text: { value: 'Resistance', size: 'small', hAlign: 'right', vAlign: 'top' },
      props: null,
      includeText: false,
      isDefault: false,
      createdAt: 100,
      updatedAt: 100,
    };

    const patchStyleOnly = buildPatchFromTemplate(styleOnlyTemplate, manualDrawing);
    assert.equal(patchStyleOnly.style?.lineColor, '#FF3B69');
    assert.equal(patchStyleOnly.style?.lineWidth, 2);
    assert.equal('text' in patchStyleOnly, false, 'Template gaya murni tidak boleh menyertakan properti text di patch');

    const withLabelTemplate = {
      ...styleOnlyTemplate,
      id: 'tpl-label',
      name: 'Support 4H',
      text: {
        value: 'Support 4H',
        fontSize: 20,
        color: '#00FF88',
        size: 'large',
        hAlign: 'right',
        vAlign: 'bottom',
        bold: true,
        italic: true,
        backgroundColor: '#0F172A',
        backgroundOpacity: 0.65,
        borderColor: '#00FF88',
        borderWidth: 1,
      },
      includeText: true,
    };

    // Saat includeText: true dan template memiliki value non-kosong, label dan tipografi template sama-sama diterapkan
    const patchWithExisting = buildPatchFromTemplate(withLabelTemplate, manualDrawing);
    assert.equal(patchWithExisting.text?.value, 'Support 4H');
    assert.equal(patchWithExisting.text?.fontSize, 20);
    assert.equal(patchWithExisting.text?.size, 'large');
    assert.equal(patchWithExisting.text?.color, '#00FF88');
    assert.equal(patchWithExisting.text?.hAlign, 'right');
    assert.equal(patchWithExisting.text?.vAlign, 'bottom');
    assert.equal(patchWithExisting.text?.bold, true);
    assert.equal(patchWithExisting.text?.italic, true);
    assert.equal(patchWithExisting.text?.backgroundColor, '#0F172A');
    assert.equal(patchWithExisting.text?.backgroundOpacity, 0.65);
    assert.equal(patchWithExisting.text?.borderColor, '#00FF88');
    assert.equal(patchWithExisting.text?.borderWidth, 1);

    // Bila template includeText: true tetapi value-nya kosong, value eksisting tetap dipertahankan
    const patchTypographyOnly = buildPatchFromTemplate(
      { ...withLabelTemplate, text: { ...withLabelTemplate.text, value: '' } },
      manualDrawing
    );
    assert.equal(patchTypographyOnly.text?.value, 'Catatan Manual Penting');
    assert.equal(patchTypographyOnly.text?.fontSize, 20);

    // Pada drawing kosong, value template dipakai sebagai default
    const emptyDrawing = {
      id: 'dw-11',
      type: 'hline',
      style: { lineColor: '#FFFFFF', lineWidth: 1, lineStyle: 'solid' },
    };
    const patchWithEmpty = buildPatchFromTemplate(withLabelTemplate, emptyDrawing);
    assert.equal(patchWithEmpty.text?.value, 'Support 4H');
    assert.equal(patchWithEmpty.text?.bold, true);
    assert.equal(patchWithEmpty.text?.fontSize, 20);
  });

  it('5. Overwrite, Rename, Delete, Set Default, dan Active Template Selection berfungsi penuh', async () => {
    const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    const persistence = new PersistenceService(adapter);
    await persistence.bootstrap();
    const svc = new DrawingTemplateService(persistence);
    await svc.hydrate();

    const tpl = await svc.saveTemplateFromDrawing(
      {
        id: 'd1',
        type: 'trendline',
        style: { lineColor: '#00F0FF', lineWidth: 1, lineStyle: 'solid' },
        text: { value: 'Trend Awal', size: 'normal', hAlign: 'center', vAlign: 'top' },
      },
      'TL Awal',
      true
    );

    const renamed = await svc.renameTemplate(tpl.id, 'TL Breakout');
    assert.equal(renamed?.name, 'TL Breakout');

    const overwritten = await svc.overwriteTemplateFromDrawing(
      tpl.id,
      {
        id: 'd1',
        type: 'trendline',
        style: { lineColor: '#FF69B4', lineWidth: 3, lineStyle: 'dotted' },
        text: { value: 'Breakout Valid', size: 'large', hAlign: 'center', vAlign: 'top' },
      },
      false
    );
    assert.equal(overwritten?.style.lineWidth, 3);
    assert.equal(overwritten?.includeText, false);
    assert.equal(overwritten?.text, null);

    await svc.setDefaultTemplate('trendline', tpl.id);
    assert.equal(svc.getDefaultTemplateForTool('trendline')?.id, tpl.id);
    assert.equal(svc.getActiveTemplateForTool('trendline')?.id, tpl.id);

    const tpl2 = await svc.saveTemplateFromDrawing(
      {
        id: 'd2',
        type: 'trendline',
        style: { lineColor: '#A855F7', lineWidth: 2, lineStyle: 'solid' },
      },
      'TL Ungu',
      false
    );

    // Pilih active template eksplisit mengalahkan default sementara
    svc.setActiveTemplateForTool('trendline', tpl2.id);
    assert.equal(svc.getActiveTemplateForTool('trendline')?.id, tpl2.id);
    assert.equal(svc.getDefaultTemplateForTool('trendline')?.id, tpl.id);

    await svc.deleteTemplate(tpl2.id);
    assert.equal(svc.getActiveTemplateForTool('trendline')?.id, tpl.id);
  });

  it('6. ChartDrawingController: applyTemplateToDrawing & auto-apply saat drawing:created (mengabaikan trading plan & duplikasi)', async () => {
    const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    const persistence = new PersistenceService(adapter);
    await persistence.bootstrap();
    const templateSvc = new DrawingTemplateService(persistence);
    await templateSvc.hydrate();

    const defaultBoxTpl = await templateSvc.saveTemplateFromDrawing(
      {
        id: 'seed-box',
        type: 'box',
        style: { lineColor: '#FF69B4', lineWidth: 2, lineStyle: 'solid', fillColor: '#FF69B4', fillOpacity: 0.1 },
        text: { value: 'OB 1H', color: '#FFFFFF', size: 'small', hAlign: 'center', vAlign: 'center', bold: true },
        props: { extendRight: true },
      },
      'OB 1H',
      true,
      { isDefault: true }
    );

    const listeners = new Map<string, Set<(payload?: any) => void>>();
    const store: any[] = [];
    const updateCalls: Array<{ id: string; patch: any }> = [];

    const mockChart = {
      on(evt: string, cb: (payload?: any) => void) {
        if (!listeners.has(evt)) listeners.set(evt, new Set());
        listeners.get(evt)!.add(cb);
      },
      off(evt: string, cb: (payload?: any) => void) {
        listeners.get(evt)?.delete(cb);
      },
      emit(evt: string, payload?: any) {
        for (const cb of listeners.get(evt) || []) cb(payload);
      },
      drawings: {
        all: () => store,
        toJSON: () => ({ version: 1, drawings: store }),
        update: (id: string, patch: any) => {
          updateCalls.push({ id, patch });
          const target = store.find((d) => d.id === id);
          if (target) {
            if (patch.style) target.style = { ...target.style, ...patch.style };
            if (patch.text !== undefined) target.text = { ...patch.text };
            if (patch.props !== undefined) target.props = { ...(target.props || {}), ...patch.props };
          }
        },
        add: (_type: string, init: any) => {
          const item = { id: init.id || `dw_${store.length + 1}`, ...init };
          store.push(item);
          mockChart.emit('drawing:created', { id: item.id });
          return item;
        },
      },
    };

    const mockWorkspace = {
      active: { symbol: 'BTCUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart },
      cells: () => [{ symbol: 'BTCUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart }],
    };

    const controller = new ChartDrawingController(persistence, templateSvc);
    controller.attachWorkspace(mockWorkspace as any, () => 'BTCUSDT', () => '15m', () => 'binance', () => 'default_workspace');

    // A. Simulasi user menggambar kotak baru secara interaktif -> drawing:created memicu auto-apply template default
    const interactiveBox = {
      id: 'dw-interactive-box',
      type: 'box',
      style: { lineColor: '#38BDF8', lineWidth: 1, lineStyle: 'solid' },
    };
    store.push(interactiveBox);
    mockChart.emit('drawing:created', { id: 'dw-interactive-box' });

    assert.equal(interactiveBox.style.lineColor, '#FF69B4');
    assert.equal((interactiveBox as any).text?.value, 'OB 1H');
    assert.deepEqual((interactiveBox as any).props, { extendRight: true });

    // B. Simulasi applyTemplateToDrawing dengan template style-only tidak menimpa teks manual
    const styleOnlyTpl = await templateSvc.saveTemplateFromDrawing(
      {
        id: 'seed-box-2',
        type: 'box',
        style: { lineColor: '#00FF88', lineWidth: 3, lineStyle: 'dashed' },
      },
      'Hijau Putus',
      false
    );
    const applied = controller.applyTemplateToDrawing('dw-interactive-box', styleOnlyTpl);
    assert.equal(applied, true);
    assert.equal(interactiveBox.style.lineColor, '#00FF88');
    assert.equal((interactiveBox as any).text?.value, 'OB 1H', 'Teks manual tidak boleh tertimpa oleh template style-only');

    // C. Simulasi drawing milik Trading Plan -> TIDAK boleh tertimpa oleh default template
    const planBox = {
      id: 'dw-plan-box',
      type: 'box',
      style: { lineColor: '#10B981', lineWidth: 1, lineStyle: 'solid', fillColor: 'rgba(16,185,129,0.04)' },
      text: { value: 'FVG', size: 'small' },
      metadata: { planId: 'plan-123' },
    };
    store.push(planBox);
    mockChart.emit('drawing:created', { id: 'dw-plan-box' });
    assert.equal(planBox.style.lineColor, '#10B981');
    assert.equal(planBox.text.value, 'FVG');

    // D. Simulasi duplicateDrawing -> TIDAK boleh tertimpa oleh default template
    const prevUpdateCount = updateCalls.length;
    const dupId = controller.duplicateDrawing('dw-plan-box');
    assert.ok(dupId);
    assert.equal(updateCalls.length, prevUpdateCount);
    assert.ok(defaultBoxTpl.id);
  });

  it('7. Verifikasi 4 titik akses UI, 3-bahasa i18n (jv/id/en), dan token CSS Neo-Quant Tonal Shell', () => {
    const root = process.cwd();
    const popoverSrc = fs.readFileSync(path.join(root, 'src/lib/components/DrawingTemplatePopover.svelte'), 'utf8');
    const chartSrc = fs.readFileSync(path.join(root, 'src/lib/components/Chart.svelte'), 'utf8');
    const toolbarSrc = fs.readFileSync(path.join(root, 'src/lib/components/DrawingToolbar.svelte'), 'utf8');
    const ctxMenuSrc = fs.readFileSync(path.join(root, 'src/lib/components/ChartContextMenu.svelte'), 'utf8');

    // Toggle "Sertakan teks label" dalam 3 bahasa (jv, id, en)
    assert.match(popoverSrc, /\$tr\('Gawa teks label',\s*'Sertakan teks label',\s*'Include text label'\)/);
    // Token semantik Neo-Quant Tonal Shell
    assert.match(popoverSrc, /var\(--bg-panel/);
    assert.match(popoverSrc, /var\(--bg-elevated/);
    assert.match(popoverSrc, /var\(--text-main/);

    // 4 titik akses UI terhubung ke DrawingTemplatePopover
    assert.match(chartSrc, /selected-drawing-bar/);
    assert.match(chartSrc, /<DrawingTemplatePopover/);
    assert.match(toolbarSrc, /<DrawingTemplatePopover/);
    assert.match(ctxMenuSrc, /<DrawingTemplatePopover/);
  });

  it('8. ChartDrawingController: normalisasi hAlign/vAlign center pada box, updateDrawingText partial merge, dan background box opt-in', async () => {
    const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    const persistence = new PersistenceService(adapter);
    await persistence.bootstrap();
    const templateSvc = new DrawingTemplateService(persistence);
    const store: any[] = [];
    const mockChart = {
      on() {},
      off() {},
      drawings: {
        all: () => store,
        get: (id: string) => store.find((d) => d.id === id) || null,
        toJSON: () => ({ version: 1, drawings: store }),
        create: (init: any) => {
          const item = { id: init.id || `dw_${store.length + 1}`, ...init };
          store.push(item);
          return item;
        },
        update: (id: string, patch: any) => {
          const target = store.find((d) => d.id === id);
          if (!target) return;
          if (patch.style) target.style = { ...(target.style || {}), ...patch.style };
          if (patch.text !== undefined) target.text = { ...patch.text };
        },
      },
    };
    const mockWorkspace = {
      active: { symbol: 'BTCUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart },
      cells: () => [{ symbol: 'BTCUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart }],
    };

    const controller = new ChartDrawingController(persistence, templateSvc);
    controller.attachWorkspace(mockWorkspace as any, () => 'BTCUSDT', () => '15m', () => 'binance', () => 'default_workspace');

    const box = controller.createDrawing({
      type: 'box',
      anchors: [{ time: 1000, price: 100 }, { time: 2000, price: 110 }],
      text: { content: 'Order Block', halign: 'center', valign: 'middle' },
    } as any);
    assert.ok(box?.id);
    const savedBox = store.find((d) => d.id === box.id);
    assert.equal(savedBox.style.fillColor, 'transparent', 'Box default tanpa backgroundColor eksplisit tetap transparan');
    assert.equal(savedBox.text.value, 'Order Block');
    assert.equal(savedBox.text.hAlign, 'center');
    assert.equal(savedBox.text.vAlign, 'center');
    assert.equal('halign' in savedBox.text, false);
    assert.equal('valign' in savedBox.text, false);

    // Partial update: ubah fontSize & backgroundColor eksplisit -> value tetap utuh, pill tersimpan di text tanpa merusak fillColor box
    const ok = controller.updateDrawingText(box.id, {
      fontSize: 24,
      bold: true,
      backgroundColor: '#1E293B',
      backgroundOpacity: 0.5,
      borderColor: '#38BDF8',
    });
    assert.equal(ok, true);
    assert.equal(savedBox.text.value, 'Order Block');
    assert.equal(savedBox.text.fontSize, 24);
    assert.equal(savedBox.text.size, 'huge');
    assert.equal(savedBox.text.bold, true);
    assert.equal(savedBox.text.backgroundColor, '#1E293B');
    assert.equal(savedBox.text.backgroundOpacity, 0.5);
    assert.equal(savedBox.text.borderColor, '#38BDF8');
    assert.equal(savedBox.style.fillColor, 'transparent', 'Text pill tidak boleh menimpa fillColor shape box');

    // context_zone tetap mempertahankan alignment pinggirnya
    const ctxBox = controller.createDrawing({
      type: 'box',
      anchors: [{ time: 1000, price: 90 }, { time: 2000, price: 95 }],
      metadata: { role: 'context_zone' },
      text: { value: 'PDL', hAlign: 'right', vAlign: 'bottom', size: 'tiny' },
    } as any);
    const savedCtx = store.find((d) => d.id === ctxBox!.id);
    assert.equal(savedCtx.text.hAlign, 'right');
    assert.equal(savedCtx.text.vAlign, 'bottom');
    assert.equal(savedCtx.style.fillColor, 'transparent');
  });

  it('9. ChartDrawingController: objek metrik tidak diam-diam mengunci fontSize: 12 saat createDrawing atau updateDrawingText non-fontSize', async () => {
    const adapter = new InMemoryLocalStorageAdapter({ memoryOnly: true });
    const persistence = new PersistenceService(adapter);
    await persistence.bootstrap();
    const templateSvc = new DrawingTemplateService(persistence);
    const store: any[] = [];
    const mockChart = {
      on() {},
      off() {},
      drawings: {
        all: () => store,
        get: (id: string) => store.find((d) => d.id === id) || null,
        toJSON: () => ({ version: 1, drawings: store }),
        create: (init: any) => {
          const item = { id: init.id || `dw_${store.length + 1}`, ...init };
          store.push(item);
          return item;
        },
        update: (id: string, patch: any) => {
          const target = store.find((d) => d.id === id);
          if (!target) return;
          if (patch.style) target.style = { ...(target.style || {}), ...patch.style };
          if (patch.text !== undefined) target.text = { ...patch.text };
        },
      },
    };
    const mockWorkspace = {
      active: { symbol: 'ETHUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart },
      cells: () => [{ symbol: 'ETHUSDT', timeframe: '15m', providerId: 'binance', chart: mockChart }],
    };

    const controller = new ChartDrawingController(persistence, templateSvc);
    controller.attachWorkspace(mockWorkspace as any, () => 'ETHUSDT', () => '15m', () => 'binance', () => 'default_workspace');

    const pos = controller.createDrawing({
      type: 'position',
      anchors: [
        { time: 1000, price: 3000 },
        { time: 2000, price: 2950 },
        { time: 2000, price: 3150 },
      ],
      text: { value: 'Setup A' },
    } as any);
    assert.ok(pos?.id);
    const savedPos = store.find((d) => d.id === pos.id);
    assert.equal(savedPos.text.value, 'Setup A');
    assert.equal(savedPos.text.fontSize, undefined, 'position baru tidak boleh mengunci fontSize');
    assert.equal(savedPos.text.size, undefined, 'position baru tidak boleh mengunci size');

    // Mengedit isi teks/warna tanpa menyentuh ukuran tidak boleh mengunci fontSize
    controller.updateDrawingText(pos.id, { value: 'Setup A Revisi', color: '#FDE047' });
    assert.equal(savedPos.text.value, 'Setup A Revisi');
    assert.equal(savedPos.text.color, '#FDE047');
    assert.equal(savedPos.text.fontSize, undefined);
    assert.equal(savedPos.text.size, undefined);

    // Override eksplisit tetap disimpan dan dipertahankan saat edit teks berikutnya
    controller.updateDrawingText(pos.id, { fontSize: 16 });
    assert.equal(savedPos.text.fontSize, 16);
    assert.equal(savedPos.text.size, 'large');
    controller.updateDrawingText(pos.id, { value: 'Setup A Final' });
    assert.equal(savedPos.text.fontSize, 16);
    assert.equal(savedPos.text.size, 'large');
  });
});
