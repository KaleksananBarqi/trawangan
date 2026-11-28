import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BybitProvider } from '../src/lib/services/bybitProvider';
import type { WebSocketLike } from '../src/lib/services/bitunixProvider';
import {
  MarketFeedService,
  getFeedConnectionHeadline,
  getFeedConnectionActionHint,
} from '../src/lib/services/market';

const ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Code Review Fixes: Lokalisasi, Kontras Tema Terang, & Status Feed Bybit', () => {
  test('1. BybitProvider melaporkan status diagnostik teknis netral (non-hardcoded Indonesian) ke healthSink saat WS/REST terganggu', async () => {
    class FailingWs implements WebSocketLike {
      readyState = 1;
      onopen: ((ev?: any) => void) | null = null;
      onmessage: ((ev: { data: any }) => void) | null = null;
      onclose: ((ev?: any) => void) | null = null;
      onerror: ((err?: any) => void) | null = null;
      constructor(public url: string) {
        setTimeout(() => {
          this.readyState = 3;
          this.onclose?.();
        }, 5);
      }
      send() {}
      close() {
        this.readyState = 3;
      }
    }

    const messages: string[] = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ retCode: 0, result: { list: [] } }), { status: 200 })) as typeof fetch;

    try {
      const provider = new BybitProvider({
        wsFactory: (u) => new FailingWs(u),
        pollFallbackMs: 25,
        baseBackoffMs: 40,
        maxBackoffMs: 80,
        staleMs: 5000,
        pingIntervalMs: 5000,
        healthSink: {
          reportStreamState(_k, _p, _state, msg) {
            if (msg) messages.push(msg);
          },
        },
      });

      const unsub = provider.subscribe('BTCUSDT', '15m', () => {});
      await new Promise((r) => setTimeout(r, 45));
      unsub();

      assert.ok(messages.length > 0, 'Harus ada laporan diagnostik saat WS & fallback kosong');
      for (const msg of messages) {
        assert.doesNotMatch(
          msg,
          /\b(terputus|Gagal|mengembalikan data kosong|menyambung ulang|tidak menerima|menyinkronkan)\b/i,
          `Pesan diagnostik BybitProvider tidak boleh hardcode bahasa Indonesia tunggal: "${msg}"`
        );
      }
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  test('2. Chart.svelte tidak lagi memakai magic string prefix check "Koneksi feed ke " dan selalu merender banner via $tr(...) + helper lokalisasi', () => {
    const chartSrc = readProjectFile('src/lib/components/Chart.svelte');
    assert.ok(
      !chartSrc.includes("startsWith('Koneksi feed ke ')") &&
        !chartSrc.includes('startsWith("Koneksi feed ke ")'),
      'Chart.svelte tidak boleh bergantung pada magic string prefix "Koneksi feed ke "'
    );
    assert.ok(
      chartSrc.includes('getFeedConnectionHeadline(feedConnectionStatus)') &&
        chartSrc.includes('getFeedConnectionActionHint(feedConnectionStatus)'),
      'Chart.svelte harus merender headline dan action hint lewat helper lokalisasi'
    );
    assert.ok(
      chartSrc.includes('{$tr(feedWarningHeadline.jv, feedWarningHeadline.id, feedWarningHeadline.en)}') &&
        chartSrc.includes('{$tr(feedWarningHint.jv, feedWarningHint.id, feedWarningHint.en)}'),
      'Chart.svelte harus merender $tr(...) untuk headline dan hint peringatan feed'
    );

    // Pastikan helper lokalisasi mendukung jv/id/en untuk bybit dan binance (termasuk Cloudflare 1.1.1.1)
    const feed = new MarketFeedService();
    feed.reportStreamState('test:bybit', 'bybit', 'blocked', 'Bybit WS disconnected');
    const headline = getFeedConnectionHeadline({ providerId: 'bybit', state: 'blocked' });
    const hint = getFeedConnectionActionHint({ providerId: 'binance', state: 'blocked' });
    assert.ok(headline.jv.includes('BYBIT') && headline.id.includes('BYBIT') && headline.en.includes('BYBIT'));
    assert.ok(hint.jv.includes('1.1.1.1') && hint.id.includes('1.1.1.1') && hint.en.includes('1.1.1.1'));
    feed.destroy();
  });

  test('3. Lencana .bybit pada WatchlistTab, Header, dan SymbolSearchModal memakai token adaptif tema (bukan #f7a600 hardcoded)', () => {
    const files = [
      'src/lib/components/right-dock/WatchlistTab.svelte',
      'src/lib/components/Header.svelte',
      'src/lib/components/SymbolSearchModal.svelte',
    ];

    for (const rel of files) {
      const src = readProjectFile(rel);
      const bybitCssMatch = src.match(/\.(?:venue-badge|provider-pill-btn|feed-badge)\.bybit\s*\{[^}]*\}/s);
      assert.ok(bybitCssMatch, `${rel} harus mendefinisikan style .bybit`);
      const block = bybitCssMatch[0];
      assert.ok(
        !/#f7a600/i.test(block) && !/247,\s*166,\s*0/.test(block),
        `${rel} tidak boleh hardcode #f7a600 / rgb(247, 166, 0) pada badge/pill .bybit`
      );
      assert.ok(
        block.includes('var(--status-warn'),
        `${rel} harus memakai token semantik var(--status-warn) agar kontras aman di mode terang & gelap`
      );
    }
  });

  test('4. FeedTab.svelte menyertakan komentar Indonesia untuk kartu Bybit serta merefleksikan status koneksi live', () => {
    const feedTabSrc = readProjectFile('src/lib/components/settings/FeedTab.svelte');
    assert.ok(
      feedTabSrc.includes('<!-- Kartu Preset Resmi Bybit Spot & Linear Perpetual -->'),
      'FeedTab.svelte harus menggunakan komentar HTML berbahasa Indonesia pada kartu Bybit'
    );
    assert.ok(
      feedTabSrc.includes('marketFeed.getConnectionStatus()') &&
        feedTabSrc.includes('marketFeed.onConnectionChange('),
      'FeedTab.svelte harus membaca & berlangganan status koneksi marketFeed untuk kartu Bybit'
    );
    assert.ok(
      !feedTabSrc.includes('\u2014'),
      'FeedTab.svelte tidak boleh mengandung em-dash (U+2014)'
    );
  });

  test('5. bybitAdapter.ts menggunakan penulisan lowercase "standar trawangan" sesuai GLOSSARY.md', () => {
    const adapterSrc = readProjectFile('src/lib/services/market/adapters/bybitAdapter.ts');
    assert.ok(
      adapterSrc.includes('standar trawangan'),
      'bybitAdapter.ts harus menggunakan "standar trawangan" (huruf kecil)'
    );
    assert.ok(
      !adapterSrc.includes('standar Trawangan'),
      'bybitAdapter.ts tidak boleh menggunakan kapitalisasi "standar Trawangan"'
    );
  });
});
