import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateThreadUsage,
  computeCacheHitPercent,
  estimateDraftTokens,
  formatTokenCount,
  parseStoredUsage,
  resolveProfileContextWindow,
  type AiProfilePublic,
} from '../src/lib/services/aiChatService';

test('formatTokenCount formats token counts compactly', () => {
  assert.equal(formatTokenCount(0), '0');
  assert.equal(formatTokenCount(320), '320');
  assert.equal(formatTokenCount(1420), '1.4K');
  assert.equal(formatTokenCount(16000), '16K');
  assert.equal(formatTokenCount(1_250_000), '1.3M');
  assert.equal(formatTokenCount(2_000_000), '2M');
});

test('computeCacheHitPercent computes cache hit percentage safely', () => {
  assert.equal(computeCacheHitPercent(1000, null), 0);
  assert.equal(computeCacheHitPercent(0, 500), 0);
  assert.equal(computeCacheHitPercent(1000, 680), 68);
  assert.equal(computeCacheHitPercent(1000, 1500), 100);
});

test('parseStoredUsage and aggregateThreadUsage aggregate metrics cleanly', () => {
  assert.equal(parseStoredUsage(null), null);
  assert.equal(parseStoredUsage('{bad'), null);
  assert.equal(parseStoredUsage('{"promptTokens":0,"completionTokens":0}'), null);

  assert.deepEqual(
    parseStoredUsage('{"promptTokens":1200,"completionTokens":300,"cachedTokens":600}'),
    {
      promptTokens: 1200,
      completionTokens: 300,
      cachedTokens: 600,
      isEstimated: false,
    }
  );

  const agg = aggregateThreadUsage([
    { role: 'user', content: 'halo' },
    {
      role: 'assistant',
      content: 'jawaban 1',
      usageJson: '{"promptTokens":1000,"completionTokens":200,"cachedTokens":500}',
    },
    {
      role: 'assistant',
      content: 'jawaban 2',
      usageJson: '{"promptTokens":2000,"completionTokens":400,"cachedTokens":1000}',
    },
  ]);
  assert.equal(agg.hasProviderUsage, true);
  assert.equal(agg.promptTokens, 3000);
  assert.equal(agg.completionTokens, 600);
  assert.equal(agg.cachedTokens, 1500);
  assert.equal(agg.cacheHitPercent, 50);
});

test('estimateDraftTokens sums messages, draft, attachments, and tool schema', () => {
  const est = estimateDraftTokens({
    messages: [{ content: 'a'.repeat(40) }], // 10 + 4 = 14
    draftText: 'b'.repeat(20), // 5
    attachmentsCount: 2, // 1536
    toolSchemaTokens: 800,
  });
  assert.equal(est, 14 + 5 + 1536 + 800);
});

test('resolveProfileContextWindow resolves configured values and fallbacks', () => {
  const base: AiProfilePublic = {
    id: 'p1',
    name: 'Local',
    protocol: 'openai_compat',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    hasApiKey: false,
    apiKeyHint: '',
    allowInsecureHttp: false,
    supportsTools: true,
    supportsVision: false,
    toolsetProfile: 'core_read_only',
    temperature: null,
    maxTokens: null,
    contextWindow: null,
    isDefault: true,
    createdAt: 1,
    updatedAt: 1,
  };

  assert.equal(resolveProfileContextWindow(null), 16384);
  assert.equal(resolveProfileContextWindow(base), 16384);
  assert.equal(resolveProfileContextWindow({ ...base, contextWindow: 32768 }), 32768);
  assert.equal(
    resolveProfileContextWindow({
      ...base,
      protocol: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
    }),
    200000
  );
  assert.equal(
    resolveProfileContextWindow({
      ...base,
      protocol: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com',
    }),
    1000000
  );
  assert.equal(
    resolveProfileContextWindow({
      ...base,
      protocol: 'openai_compat',
      baseUrl: 'https://api.groq.com/openai/v1',
    }),
    32768
  );
});
