// Unit Tests untuk Declarative Settings Registry & Search Engine (WS1)
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SETTINGS_GROUPS,
  SETTINGS_IDS_BY_TAB,
  SETTINGS_SEARCH_INDEX,
  SETTINGS_TABS,
  SUB_TAB_LABELS,
  getSettingsEntryById,
  getSettingsGroupDef,
  getSettingsTabDef,
  resolveSettingsTarget,
  resolveTrText,
  searchSettings,
  type SettingsTabId
} from '../src/lib/settings/settingsRegistry';
import { translateInstant } from '../src/lib/i18n';

const EXPECTED_TAB_ORDER: readonly SettingsTabId[] = [
  'general',
  'chart',
  'appearance',
  'notifications',
  'profile',
  'feed',
  'broker',
  'rembug',
  'mcp',
  'system',
  'about',
  'help'
];

test('Settings Registry & Search Engine Suite', async (t) => {
  await t.test('1. Integritas 4 grup & 12 tab kanonis tanpa duplikasi atau tab hilang', () => {
    assert.equal(SETTINGS_GROUPS.length, 4);
    assert.equal(SETTINGS_TABS.length, 12);

    assert.deepEqual(
      SETTINGS_TABS.map((tab) => tab.id),
      EXPECTED_TAB_ORDER
    );

    const groupIds = new Set(SETTINGS_GROUPS.map((g) => g.id));
    assert.equal(groupIds.size, 4);

    const seenInGroups: SettingsTabId[] = [];
    for (const group of SETTINGS_GROUPS) {
      for (const tabId of group.tabIds) {
        assert.equal(
          seenInGroups.includes(tabId),
          false,
          `Tab ${tabId} tidak boleh terduplikasi lintas grup`
        );
        seenInGroups.push(tabId);
        const tabDef = getSettingsTabDef(tabId);
        assert.equal(tabDef.groupId, group.id);
      }
    }

    assert.deepEqual(seenInGroups, EXPECTED_TAB_ORDER);
    assert.equal(getSettingsTabDef('help').badgeShortcut, 'F1');
  });

  await t.test('2. Keunikan ID, validitas relasi tab/grup, dan cakupan minimal 65 entri', () => {
    assert.ok(
      SETTINGS_SEARCH_INDEX.length >= 65,
      `Minimal 65 pengaturan terindeks, saat ini: ${SETTINGS_SEARCH_INDEX.length}`
    );

    const seenIds = new Set<string>();
    const tabSet = new Set(SETTINGS_TABS.map((tab) => tab.id));

    for (const entry of SETTINGS_SEARCH_INDEX) {
      assert.equal(seenIds.has(entry.id), false, `Duplikat setting id: ${entry.id}`);
      seenIds.add(entry.id);

      assert.ok(tabSet.has(entry.tabId), `Tab tidak valid pada ${entry.id}: ${entry.tabId}`);
      const tabDef = getSettingsTabDef(entry.tabId);
      assert.equal(
        entry.groupId,
        tabDef.groupId,
        `groupId pada ${entry.id} (${entry.groupId}) tidak cocok dengan tab ${entry.tabId} (${tabDef.groupId})`
      );

      // Pastikan seluruh teks jv/id/en terisi dan bebas em dash
      for (const field of [entry.label, entry.desc]) {
        for (const lang of ['jv', 'id', 'en'] as const) {
          assert.ok(field[lang].trim().length > 0, `Teks ${lang} kosong pada ${entry.id}`);
          assert.equal(field[lang].includes('—'), false, `Dilarang memakai em dash pada ${entry.id}`);
        }
      }

      // Pastikan sub-tab yang terdaftar valid untuk tab multi-panel
      if (entry.tabId === 'appearance') {
        assert.ok(
          ['themes', 'palette', 'typography'].includes(entry.subTabId ?? ''),
          `subTabId appearance tidak valid pada ${entry.id}: ${entry.subTabId}`
        );
      } else if (entry.tabId === 'rembug') {
        assert.ok(
          ['profiles', 'personas', 'commands'].includes(entry.subTabId ?? ''),
          `subTabId rembug tidak valid pada ${entry.id}: ${entry.subTabId}`
        );
      } else if (entry.tabId === 'broker') {
        assert.ok(
          ['connection', 'defaults', 'guide'].includes(entry.subTabId ?? ''),
          `subTabId broker tidak valid pada ${entry.id}: ${entry.subTabId}`
        );
      }

      assert.equal(getSettingsEntryById(entry.id)?.id, entry.id);
    }

    // Setiap tab wajib memiliki minimal satu pengaturan terindeks dan selaras dengan SETTINGS_IDS_BY_TAB
    for (const tabId of EXPECTED_TAB_ORDER) {
      assert.ok(SETTINGS_IDS_BY_TAB[tabId].length > 0, `Tab ${tabId} harus punya entri terindeks`);
    }
    const flattenedIds = Object.values(SETTINGS_IDS_BY_TAB).flat();
    assert.equal(flattenedIds.length, SETTINGS_SEARCH_INDEX.length);
  });

  await t.test('3. Alias resolver resolveSettingsTarget dan helper lookup', () => {
    assert.deepEqual(resolveSettingsTarget('typography'), {
      tabId: 'appearance',
      subTabId: 'typography'
    });
    assert.deepEqual(resolveSettingsTarget('notifications'), {
      tabId: 'notifications'
    });
    assert.deepEqual(resolveSettingsTarget('broker'), {
      tabId: 'broker'
    });
    assert.deepEqual(resolveSettingsTarget(undefined), { tabId: 'general' });
    assert.deepEqual(resolveSettingsTarget('tidak-ada'), { tabId: 'general' });

    const group = getSettingsGroupDef('connectivity_ai');
    assert.equal(resolveTrText(group.label, 'id'), 'Konektivitas & AI');
    assert.equal(resolveTrText(group.label, 'en'), 'Connectivity & AI');
    assert.equal(resolveTrText(group.label, 'jv'), 'Konektivitas & AI');
    assert.equal(getSettingsEntryById('nonexistent.id'), undefined);
  });

  await t.test('4. Query kosong/whitespace mengembalikan hasil kosong dan 12 hitungan tab bernilai 0', () => {
    for (const emptyQuery of ['', '   ', '\t\n']) {
      const output = searchSettings(emptyQuery, 'id');
      assert.deepEqual(output.results, []);
      assert.equal(Object.keys(output.tabMatchCounts).length, 12);
      for (const tabId of EXPECTED_TAB_ORDER) {
        assert.equal(output.tabMatchCounts[tabId], 0);
      }
    }
  });

  await t.test('5. Pencarian multi-token AND & lintas bahasa (jv/id/en)', () => {
    // Multi-token: cloud + telegram harus mengarah ke Cloud Alert Relay
    const cloudTg = searchSettings('cloud telegram', 'jv');
    assert.ok(cloudTg.results.length > 0);
    assert.equal(cloudTg.results[0].entry.id, 'notifications.cloud-relay');

    // Multi-token: font + mono harus menempatkan Monospace di peringkat pertama
    const fontMono = searchSettings('font mono', 'id');
    assert.ok(fontMono.results.length > 0);
    assert.equal(fontMono.results[0].entry.id, 'appearance.font-mono');
    assert.equal(fontMono.results[0].entry.subTabId, 'typography');

    // Lintas bahasa: kata Inggris di mode Jawa tetap menemukan hasil tepat
    const tzInJv = searchSettings('timezone', 'jv');
    assert.equal(tzInJv.results[0]?.entry.id, 'general.timezone');

    // Lintas bahasa: kata Indonesia di mode Inggris tetap menemukan hasil tepat
    const bahasaInEn = searchSettings('bahasa', 'en');
    assert.equal(bahasaInEn.results[0]?.entry.id, 'general.language');

    // Lintas bahasa: ukuran huruf di mode Inggris tetap menemukan font-size
    const ukuranHuruf = searchSettings('ukuran huruf', 'en');
    assert.equal(ukuranHuruf.results[0]?.entry.id, 'appearance.font-size');

    // Multi-token tanpa kecocokan bersama harus mengembalikan kosong
    const noMatch = searchSettings('cloudflare webgl', 'id');
    assert.equal(noMatch.results.length, 0);
  });

  await t.test('6. Prioritas pembobotan (label > keywords > desc) & boost bahasa aktif', () => {
    // "watermark" ada di label chart.watermark & profile.anti-theft-watermark
    const wm = searchSettings('watermark', 'id');
    assert.ok(wm.results.length >= 2);
    assert.ok(
      wm.results[0].entry.id === 'chart.watermark' ||
        wm.results[0].entry.id === 'profile.anti-theft-watermark'
    );

    // "telegram" harus mengutamakan label notifications.telegram-bot di atas cloud-relay
    const tg = searchSettings('telegram', 'id');
    assert.equal(tg.results[0].entry.id, 'notifications.telegram-bot');
    const relayIndex = tg.results.findIndex((r) => r.entry.id === 'notifications.cloud-relay');
    assert.ok(relayIndex > 0, 'notifications.cloud-relay harus berada di bawah telegram-bot');
    assert.ok(tg.results[0].score > tg.results[relayIndex].score);

    // Pastikan skor terurut menurun secara monoton
    for (let i = 1; i < tg.results.length; i++) {
      assert.ok(tg.results[i - 1].score >= tg.results[i].score);
    }

    // Uji akurasi tabMatchCounts untuk semua 12 tab
    const sumCounts = Object.values(tg.tabMatchCounts).reduce((acc, n) => acc + n, 0);
    assert.equal(sumCounts, tg.results.length);
    for (const tabId of EXPECTED_TAB_ORDER) {
      const expectedCount = tg.results.filter((r) => r.entry.tabId === tabId).length;
      assert.equal(tg.tabMatchCounts[tabId], expectedCount);
    }

    // Pastikan skor label aktif lebih tinggi saat membandingkan bahasa aktif yang cocok
    const idLang = searchSettings('bahasa', 'id');
    const enLang = searchSettings('bahasa', 'en');
    assert.ok(idLang.results[0].score > enLang.results[0].score);
  });

  await t.test('7. Label SETTINGS_TABS selaras karakter-per-karakter dengan i18n navKey (jv/id/en)', () => {
    for (const tab of SETTINGS_TABS) {
      for (const lang of ['jv', 'id', 'en'] as const) {
        assert.equal(
          tab.label[lang],
          translateInstant(lang, tab.navKey),
          `Label ${tab.id} (${lang}) harus sama dengan ${tab.navKey}`
        );
      }
    }

    // Pastikan seluruh label sub-tab kanonis terisi dan bebas em dash
    for (const [subTabId, trLabel] of Object.entries(SUB_TAB_LABELS)) {
      for (const lang of ['jv', 'id', 'en'] as const) {
        assert.ok(trLabel[lang].trim().length > 0, `SUB_TAB_LABELS.${subTabId}.${lang} kosong`);
        assert.equal(trLabel[lang].includes('—'), false, `Em dash dilarang pada SUB_TAB_LABELS.${subTabId}`);
      }
    }
  });
});
