import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { ParsedTradingPlan } from '../src/lib/services/planParserService';
import {
  buildSnapshotCaptionText,
  resolveSnapshotMetadata,
  resolveSnapshotRequest,
} from '../src/lib/services/snapshotComposer';
import type { AppSettings } from '../src/lib/types/market';

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    timezone: 'Asia/Jakarta',
    colorModePreference: 'dark',
    themePreset: 'signature',
    activeDarkPreset: 'signature',
    activeLightPreset: 'red_folder',
    syncChartWithAppTheme: false,
    chartThemePreset: 'keraton',
    activeDarkChartPreset: 'keraton',
    activeLightChartPreset: 'red_folder',
    snapshotIncludeFrame: true,
    snapshotScaleMultiplier: 2,
    snapshotIncludePrice: true,
    snapshotIncludeTimestamp: true,
    snapshotThesisLayout: 'side-panel',
    snapshotScope: 'active',
    ...overrides,
  } as AppSettings;
}

const samplePlan = {
  id: 'plan-1',
  symbol: 'BTCUSDT',
  bias: 'bullish',
  entry: 95000,
  stopLoss: 93500,
  targets: [{ label: 'TP1', price: 98000, rMultiple: 2 }],
  tradeThesis: '[FAKTA] Break of structure H1.',
  reasons: ['BOS'],
  contextZones: [],
  rawText: '',
  riskAmount: 100,
  riskPercent: 1,
  validation: { isValid: true, warnings: [], errors: [] },
} as unknown as ParsedTradingPlan & { id: string; symbol: string };

describe('snapshotComposer', () => {
  it('menghasilkan opsi tema, timezone, dan watermark yang identik untuk Quick dan Preview', () => {
    const settings = makeSettings({
      timezone: 'UTC',
      securityWatermark: {
        enabled: true,
        text: '@trader',
        opacity: 0.15,
        showOnLiveCanvas: false,
      },
    });

    const quickOpts = resolveSnapshotRequest({
      appSettings: settings,
      symbol: 'BTCUSDT',
      timeframe: '1h',
      providerId: 'binance',
      lastPrice: 95200,
      layout: '1',
      activePlans: [samplePlan],
      showThesisCards: true,
      systemIsDark: true,
    });

    const previewOpts = resolveSnapshotRequest({
      appSettings: settings,
      symbol: 'BTCUSDT',
      timeframe: '1h',
      providerId: 'binance',
      lastPrice: 95200,
      layout: '1',
      activePlans: [samplePlan],
      selectedPlan: samplePlan,
      includeFrame: true,
      includePrice: true,
      includeTimestamp: true,
      includeWatermark: true,
      systemIsDark: true,
    });

    assert.equal(quickOpts.mode, 'branded');
    assert.equal(previewOpts.mode, 'branded');
    assert.equal(quickOpts.backgroundColor, previewOpts.backgroundColor);
    assert.equal(quickOpts.metadata.timezone, 'UTC');
    assert.equal(previewOpts.metadata.timezone, 'UTC');
    assert.equal(quickOpts.watermark?.enabled, true);
    assert.equal(previewOpts.watermark?.enabled, true);
    assert.equal((quickOpts.tradingPlan as { id?: string } | null)?.id, 'plan-1');
    assert.equal((previewOpts.tradingPlan as { id?: string } | null)?.id, 'plan-1');
  });

  it('memakai metadata multi-chart pada desktop scope all, namun tetap aktif pada mode mobile', () => {
    const multiMeta = resolveSnapshotMetadata({
      symbol: 'BTCUSDT',
      timeframe: '1h',
      layout: '2x2',
      scope: 'all',
      lastPrice: 95000,
      orientation: 'desktop',
    });
    assert.equal(multiMeta.symbol, 'MULTI-CHART GRID');
    assert.equal(multiMeta.lastPrice, null);
    assert.equal(multiMeta.scope, 'all');

    const mobileOpts = resolveSnapshotRequest({
      appSettings: makeSettings(),
      symbol: 'BTCUSDT',
      timeframe: '1h',
      lastPrice: 95000,
      layout: '2x2',
      scope: 'all',
      orientation: 'mobile',
      mobileAspect: 'story-9-16',
      mobileCropMode: 'auto-plan',
      mobileShowThesis: true,
      activePlans: [samplePlan],
      showThesisCards: false,
    });
    assert.equal(mobileOpts.metadata.symbol, 'BTCUSDT');
    assert.equal(mobileOpts.metadata.scope, 'active');
    assert.equal(mobileOpts.mobileShowThesis, true);
    assert.equal(mobileOpts.thesisLayout, 'hidden');
  });

  it('membuat opsi clean mode tanpa frame dan membangun caption bebas tag epistemik', () => {
    const cleanOpts = resolveSnapshotRequest({
      appSettings: makeSettings({ snapshotIncludeFrame: false }),
      symbol: 'ETHUSDT',
      timeframe: '4h',
      lastPrice: 3400,
      layout: '1',
      includeWatermark: false,
    });
    assert.equal(cleanOpts.mode, 'clean');
    assert.equal(cleanOpts.watermark?.enabled, false);

    const caption = buildSnapshotCaptionText(samplePlan, {
      symbol: 'BTCUSDT',
      timeframe: '1h',
    });
    assert.match(caption, /LONG BTCUSDT/);
    assert.match(caption, /Break of structure H1\./);
    assert.ok(!caption.includes('[FAKTA]'));
  });
});
