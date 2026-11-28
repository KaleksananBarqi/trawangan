import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { localizeBrokerBridgeError } from '../src/lib/services/brokerBridgeService';

describe('localizeBrokerBridgeError: pesan error Rust dipetakan ke 3 bahasa', () => {
  const cases: Array<[string, RegExp, RegExp, RegExp]> = [
    ['Invalid X-Trawangan-Token', /token/i, /token/i, /token/i],
    ['MT5 bridge token is not configured', /token/i, /token/i, /token/i],
    ['Browser origin is not allowed', /browser/i, /browser/i, /browser/i],
    ['Gagal membaca socket: reset', /socket/i, /socket/i, /socket/i],
    ['Timeout menunggu konfirmasi (ACK) dari EA TrawanganMT5Bridge.mq5. Pastikan x', /ACK/, /ACK/, /ACK/],
  ];
  for (const [raw, jv, id, en] of cases) {
    test(`memetakan "${raw.slice(0, 32)}"`, () => {
      const outJv = localizeBrokerBridgeError(raw, 'jv');
      const outId = localizeBrokerBridgeError(new Error(raw), 'id');
      const outEn = localizeBrokerBridgeError(raw, 'en');
      assert.notEqual(outJv, raw);
      assert.notEqual(outId, raw);
      assert.notEqual(outEn, raw);
      assert.match(outJv, jv);
      assert.match(outId, id);
      assert.match(outEn, en);
      assert.notEqual(outJv, outId);
      assert.notEqual(outId, outEn);
    });
  }

  test('pesan tak dikenal (mis. error asli broker MT5) dikembalikan apa adanya', () => {
    const raw = 'MT5 Error [10018]: Market closed';
    assert.equal(localizeBrokerBridgeError(raw, 'id'), raw);
  });
});
