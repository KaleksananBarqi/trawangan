// Tes unit interface `mcpBootFacade` (Plan P4.2).
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createMcpBootFacade, type McpRuntimeModules } from '../src/lib/services/mcpBootFacade';
import type { McpBridgeHostDeps } from '../src/lib/services/mcpHostAdapter';

function createFakeDeps(): McpBridgeHostDeps {
  return {} as McpBridgeHostDeps;
}

function createFakeRuntime() {
  const events: string[] = [];
  let attachCalls = 0;
  let createHostCalls = 0;
  let clearCalls: Array<string | undefined> = [];
  let disposeCalls = 0;
  let syncCalls = 0;

  const runtime: McpRuntimeModules = {
    mcpBridge: {
      attach: async () => {
        attachCalls += 1;
      },
      emitDomainEvent: (kind, uri) => {
        events.push(uri ? `${kind}:${uri}` : kind);
      },
      scheduleSync: () => {
        syncCalls += 1;
      },
      dispose: () => {
        disposeCalls += 1;
      },
    },
    createMcpBridgeHost: () => {
      createHostCalls += 1;
      return {} as any;
    },
    clearMcpDrawingsOnCanvas: (source) => {
      clearCalls.push(source);
      return 3;
    },
  };

  return {
    runtime,
    stats: () => ({ events, attachCalls, createHostCalls, clearCalls, disposeCalls, syncCalls }),
  };
}

describe('mcpBootFacade (P4.2)', () => {
  test('saat checkEnabled() false, loader tidak dipanggil dan seluruh method sinkron menjadi no-op aman', async () => {
    let loaderCalls = 0;
    const facade = createMcpBootFacade({
      loadRuntime: async () => {
        loaderCalls += 1;
        return createFakeRuntime().runtime;
      },
    });

    const attached = await facade.attachIfEnabled(createFakeDeps, async () => false);
    assert.equal(attached, false);
    assert.equal(facade.isAttached, false);
    assert.equal(loaderCalls, 0);

    facade.emitDomainEvent('resource_updated', 'trawangan://chart/active/state');
    facade.emitDomainEvent('resources_list_changed');
    facade.scheduleSync();
    facade.dispose();
    assert.equal(facade.isAttached, false);
    assert.equal(loaderCalls, 0);
  });

  test('saat checkEnabled() true, loader dipanggil tepat 1x meski attachIfEnabled dipanggil paralel dan event diteruskan', async () => {
    let loaderCalls = 0;
    const fake = createFakeRuntime();
    const facade = createMcpBootFacade({
      loadRuntime: async () => {
        loaderCalls += 1;
        await new Promise((r) => setTimeout(r, 10));
        return fake.runtime;
      },
    });

    const [a, b, c] = await Promise.all([
      facade.attachIfEnabled(createFakeDeps, async () => true),
      facade.attachIfEnabled(createFakeDeps, async () => true),
      facade.attachIfEnabled(createFakeDeps, async () => true),
    ]);

    assert.equal(a, true);
    assert.equal(b, true);
    assert.equal(c, true);
    assert.equal(facade.isAttached, true);
    assert.equal(loaderCalls, 1);
    assert.equal(fake.stats().attachCalls, 1);
    assert.equal(fake.stats().createHostCalls, 1);

    facade.emitDomainEvent('resource_updated', 'trawangan://alerts/list');
    facade.emitDomainEvent('resources_list_changed');
    facade.scheduleSync();
    assert.deepEqual(fake.stats().events, [
      'resource_updated:trawangan://alerts/list',
      'resources_list_changed',
    ]);
    assert.equal(fake.stats().syncCalls, 1);

    const cleared = await facade.clearMcpDrawings('chat');
    assert.equal(cleared, 3);
    assert.deepEqual(fake.stats().clearCalls, ['chat']);

    facade.dispose();
    assert.equal(fake.stats().disposeCalls, 1);
    assert.equal(facade.isAttached, false);
  });

  test('clearMcpDrawings saat belum attached memuat modul on-demand tanpa memasang host MCP penuh', async () => {
    let loaderCalls = 0;
    const fake = createFakeRuntime();
    const facade = createMcpBootFacade({
      loadRuntime: async () => {
        loaderCalls += 1;
        return fake.runtime;
      },
    });

    const cleared = await facade.clearMcpDrawings('all');
    assert.equal(cleared, 3);
    assert.equal(loaderCalls, 1);
    assert.equal(fake.stats().attachCalls, 0);
    assert.equal(facade.isAttached, false);
    assert.deepEqual(fake.stats().clearCalls, ['all']);
  });

  test('ensureAttached memasang runtime memakai getHostDeps yang disimpan saat boot ketika MCP diaktifkan belakangan', async () => {
    let loaderCalls = 0;
    const fake = createFakeRuntime();
    const facade = createMcpBootFacade({
      loadRuntime: async () => {
        loaderCalls += 1;
        return fake.runtime;
      },
    });

    assert.equal(await facade.attachIfEnabled(createFakeDeps, async () => false), false);
    assert.equal(loaderCalls, 0);

    const enabledLater = await facade.ensureAttached();
    assert.equal(enabledLater, true);
    assert.equal(loaderCalls, 1);
    assert.equal(fake.stats().attachCalls, 1);
    assert.equal(facade.isAttached, true);
  });
});
