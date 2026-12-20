import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMcpDrawingSpec,
  resolveSourceTag,
  sourceTagAlertPrefix,
  sourceTagLabel,
  sourceTagPlanPrefix,
} from '../src/lib/services/mcpBridgeService';
import { parseTradingPlan } from '../src/lib/services/planParserService';

test('resolveSourceTag and ownership helpers isolate chat vs mcp', () => {
  assert.equal(resolveSourceTag('chat'), 'chat');
  assert.equal(resolveSourceTag('mcp'), 'mcp');
  assert.equal(resolveSourceTag(undefined), 'mcp');
  assert.equal(sourceTagLabel('chat'), 'Rembug');
  assert.equal(sourceTagLabel('mcp'), 'MCP');
  assert.equal(sourceTagAlertPrefix('chat'), '[Rembug]');
  assert.equal(sourceTagAlertPrefix('mcp'), '[MCP]');
  assert.equal(sourceTagPlanPrefix('chat'), 'chat_plan_');
  assert.equal(sourceTagPlanPrefix('mcp'), 'mcp_plan_');
});

test('normalizeMcpDrawingSpec stamps metadata.source per caller', () => {
  const fromChat = normalizeMcpDrawingSpec(
    { type: 'hline', price: 95000 },
    { source: 'chat', tag: 'smc' }
  );
  assert.equal(fromChat.metadata.source, 'chat');

  const fromMcp = normalizeMcpDrawingSpec(
    { type: 'hline', price: 94000 },
    { source: 'mcp' }
  );
  assert.equal(fromMcp.metadata.source, 'mcp');
});

test('deterministic plan parser detects valid LLM markdown trade plan for ActionablePlanCard', () => {
  const md = [
    'Bias: LONG BTCUSDT',
    'Entry: 95000',
    'Stop Loss: 93500',
    'TP1: 98000',
    'TP2: 100500',
  ].join('\n');
  const parsed = parseTradingPlan(md);
  assert.ok(parsed);
  assert.equal(parsed.bias, 'bullish');
  assert.equal(parsed.entry, 95000);
  assert.equal(parsed.stopLoss, 93500);
  assert.ok(parsed.targets && parsed.targets.length >= 2);
});
