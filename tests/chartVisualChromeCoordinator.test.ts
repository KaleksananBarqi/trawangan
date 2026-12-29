import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCanvasFontFamily,
  resolveCanvasMonoFontFamily,
  resolveVisualThemeState,
} from '../src/lib/services/chartVisualChromeCoordinator';
import { ChartSessionController } from '../src/lib/services/chartSessionController';

function withMockedDocumentStyles(vars: Record<string, string>, fn: () => void): void {
  const prevDocument = (globalThis as any).document;
  const prevGetComputedStyle = (globalThis as any).getComputedStyle;
  (globalThis as any).document = { documentElement: {} };
  (globalThis as any).getComputedStyle = () => ({
    getPropertyValue: (name: string) => vars[name] ?? '',
  });
  try {
    fn();
  } finally {
    if (prevDocument === undefined) delete (globalThis as any).document;
    else (globalThis as any).document = prevDocument;
    if (prevGetComputedStyle === undefined) delete (globalThis as any).getComputedStyle;
    else (globalThis as any).getComputedStyle = prevGetComputedStyle;
  }
}

test.describe('resolveCanvasMonoFontFamily', () => {
  test('mengembalikan fallback default saat document undefined', () => {
    const prevDocument = (globalThis as any).document;
    delete (globalThis as any).document;
    try {
      assert.equal(
        resolveCanvasMonoFontFamily(),
        "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"
      );
    } finally {
      if (prevDocument !== undefined) (globalThis as any).document = prevDocument;
    }
  });

  test('menolak --font-mono kosong atau mengandung var(...) dan memakai fallback', () => {
    withMockedDocumentStyles({ '--font-mono': 'var(--font-code)' }, () => {
      assert.equal(
        resolveCanvasMonoFontFamily(),
        "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"
      );
    });

    withMockedDocumentStyles({ '--font-mono': '   ' }, () => {
      assert.equal(
        resolveCanvasMonoFontFamily(),
        "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"
      );
    });
  });

  test('mengembalikan nilai --font-mono asli saat valid', () => {
    withMockedDocumentStyles({ '--font-mono': "'Fira Code', monospace" }, () => {
      assert.equal(resolveCanvasMonoFontFamily(), "'Fira Code', monospace");
    });
  });

  test('membaca --font-code sebagai fallback CSS bila --font-mono kosong atau mengandung var(...)', () => {
    withMockedDocumentStyles(
      { '--font-mono': 'var(--font-code)', '--font-code': "'Consolas', monospace" },
      () => {
        assert.equal(resolveCanvasMonoFontFamily(), "'Consolas', monospace");
      }
    );
  });

  test('menyelesaikan preferredMonoFont dari MONO_FONT_OPTIONS atau CSS stack mentah', () => {
    withMockedDocumentStyles({ '--font-mono': "'JetBrains Mono', monospace" }, () => {
      assert.equal(resolveCanvasMonoFontFamily('Fira Code'), "'Fira Code', monospace");
      assert.equal(
        resolveCanvasMonoFontFamily("'IBM Plex Mono', monospace"),
        "'IBM Plex Mono', monospace"
      );
      assert.equal(resolveCanvasMonoFontFamily('var(--font-code)'), "'JetBrains Mono', monospace");
    });
  });
});

test.describe('resolveCanvasFontFamily', () => {
  test('menyelesaikan preferredUiFont dari UI_FONT_OPTIONS sebelum CSS variable', () => {
    withMockedDocumentStyles({ '--font-ui': "'Plus Jakarta Sans', sans-serif" }, () => {
      assert.equal(resolveCanvasFontFamily('Inter'), "'Inter', sans-serif");
      assert.equal(
        resolveCanvasFontFamily('System'),
        "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      );
    });
  });
});

test.describe('resolveVisualThemeState', () => {
  const baseSnap = {
    themePreset: 'signature' as const,
    fontSize: 12,
    hollowCandles: false,
    gridMode: 'normal' as const,
    timezone: 'Asia/Jakarta',
    showCurrentPriceLine: true,
    priceScaleCountdown: false,
    resolveGridColor: () => 'rgba(255,255,255,0.08)',
  };

  test('menyertakan monoFontFamily, fontFamily, dan menyelaraskan globalRendererPatch.layout', () => {
    withMockedDocumentStyles(
      { '--font-ui': "'Plus Jakarta Sans', sans-serif", '--font-mono': "'JetBrains Mono', monospace" },
      () => {
        const state = resolveVisualThemeState({
          ...baseSnap,
          fontSize: 14.4,
          fontFamilyUi: 'Inter',
          fontFamilyMono: 'Fira Code',
        });

        assert.equal(state.themeObj.fontSize, 14);
        assert.equal(state.themeObj.fontFamily, "'Inter', sans-serif");
        assert.equal(state.themeObj.monoFontFamily, "'Fira Code', monospace");
        assert.equal(state.globalRendererPatch.layout.fontSize, 14);
        assert.equal(state.globalRendererPatch.layout.fontFamily, "'Inter', sans-serif");
      }
    );
  });

  test('melakukan clamp themeObj.fontSize dan layout.fontSize pada rentang 9..32', () => {
    const low = resolveVisualThemeState({ ...baseSnap, fontSize: 4 });
    const high = resolveVisualThemeState({ ...baseSnap, fontSize: 48 });

    assert.equal(low.themeObj.fontSize, 9);
    assert.equal(low.globalRendererPatch.layout.fontSize, 9);
    assert.equal(high.themeObj.fontSize, 32);
    assert.equal(high.globalRendererPatch.layout.fontSize, 32);
  });
});

function createThemeTrackingWorkspace() {
  const events = {
    workspaceThemes: [] as any[],
    chartThemes: [] as any[],
    rendererThemes: [] as any[],
    appliedConfigs: [] as any[],
    userDrawingsRenders: 0,
    invalidations: [] as number[],
  };

  let currentRendererTheme: any = {};
  const mockCell: any = {
    id: 'cell_main',
    symbol: 'binance:BTCUSDT',
    timeframe: '15',
    chart: {
      setTheme(theme: any) {
        events.chartThemes.push(theme);
      },
      setSurfaceBackground() {},
      renderer: {
        renderer: {
          setTheme(theme: any) {
            currentRendererTheme = { ...theme };
            events.rendererThemes.push(theme);
            events.userDrawingsRenders += 1;
          },
          applyConfig(patch: any) {
            events.appliedConfigs.push(patch);
            if (patch?.layout?.fontFamily) {
              currentRendererTheme = {
                ...currentRendererTheme,
                fontFamily: patch.layout.fontFamily,
              };
            }
          },
          getConfig() {
            return { candles: { upColor: '#F7F7F7', downColor: '#FF69B4' } };
          },
          scene: {},
          scheduler: {
            invalidate(level: number) {
              events.invalidations.push(level);
            },
          },
        },
      },
    },
  };

  const workspace: any = {
    cells: () => [mockCell],
    cell: (id: string) => (id === 'cell_main' ? mockCell : null),
    active: mockCell,
    setTheme(theme: any) {
      events.workspaceThemes.push(theme);
    },
    on: () => () => {},
    destroy: () => {},
  };

  const container: any = {
    nodeType: 1,
    tagName: 'DIV',
    clientWidth: 1200,
    clientHeight: 800,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 }),
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  return {
    workspace,
    container,
    events,
    getCurrentRendererTheme: () => currentRendererTheme,
    resetEvents() {
      events.workspaceThemes.length = 0;
      events.chartThemes.length = 0;
      events.rendererThemes.length = 0;
      events.appliedConfigs.length = 0;
      events.userDrawingsRenders = 0;
      events.invalidations.length = 0;
    },
  };
}

test.describe('ChartSessionController propagasi tipografi ke Vela', () => {
  test('applyReactiveProps mendeteksi perubahan fontSize, fontFamilyMono, dan fontFamilyUi lalu memperbarui themeObj dan repaint', () => {
    const mock = createThemeTrackingWorkspace();
    const controller = new ChartSessionController({
      symbol: 'BTCUSDT',
      timeframe: '15m',
      themePreset: 'signature',
      fontSize: 12,
      fontFamilyUi: 'Plus Jakarta Sans',
      fontFamilyMono: 'JetBrains Mono',
      workspaceFactory: () => mock.workspace,
    });

    controller.attach(mock.container);
    assert.equal(mock.getCurrentRendererTheme().fontSize, 12);
    assert.equal(mock.getCurrentRendererTheme().fontFamily, "'Plus Jakarta Sans', sans-serif");
    assert.equal(mock.getCurrentRendererTheme().monoFontFamily, "'JetBrains Mono', monospace");

    // 1. Ganti fontFamilyMono saja -> memicu update tema + repaint drawing layer
    mock.resetEvents();
    controller.applyReactiveProps({ fontFamilyMono: 'Fira Code' });
    assert.equal(mock.events.workspaceThemes.length, 1);
    assert.equal(mock.events.chartThemes.length, 1);
    assert.equal(mock.events.rendererThemes.length, 1);
    assert.equal(mock.events.workspaceThemes[0].monoFontFamily, "'Fira Code', monospace");
    assert.equal(mock.events.rendererThemes[0].monoFontFamily, "'Fira Code', monospace");
    assert.equal(mock.events.userDrawingsRenders, 1);
    assert.ok(mock.events.invalidations.includes(7));

    // 2. Pemanggilan ulang dengan fontFamilyMono sama -> no-op ketat
    mock.resetEvents();
    controller.applyReactiveProps({ fontFamilyMono: 'Fira Code' });
    assert.equal(mock.events.workspaceThemes.length, 0);
    assert.equal(mock.events.rendererThemes.length, 0);
    assert.equal(mock.events.userDrawingsRenders, 0);

    // 3. Ganti fontFamilyUi + fontSize sekaligus -> satu pemanggilan setTheme + layout sinkron
    mock.resetEvents();
    controller.applyReactiveProps({ fontFamilyUi: 'Inter', fontSize: 15 });
    assert.equal(mock.events.workspaceThemes.length, 1);
    assert.equal(mock.events.rendererThemes.length, 1);
    assert.equal(mock.events.rendererThemes[0].fontSize, 15);
    assert.equal(mock.events.rendererThemes[0].fontFamily, "'Inter', sans-serif");
    assert.equal(mock.events.rendererThemes[0].monoFontFamily, "'Fira Code', monospace");
    const lastLayout = mock.events.appliedConfigs[mock.events.appliedConfigs.length - 1]?.layout;
    assert.equal(lastLayout?.fontSize, 15);
    assert.equal(lastLayout?.fontFamily, "'Inter', sans-serif");
    assert.equal(mock.getCurrentRendererTheme().fontFamily, "'Inter', sans-serif");
    assert.equal(mock.events.userDrawingsRenders, 1);
    assert.equal(controller.getSnapshot().fontFamilyUi, 'Inter');
    assert.equal(controller.getSnapshot().fontFamilyMono, 'Fira Code');

    controller.destroy();
  });
});
