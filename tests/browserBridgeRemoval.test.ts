// Kontrak Pengujian Penghapusan Chart Deep Link Bridge, Userscript, & Smart Clipboard Watcher (#169)
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const readRepoFile = (relPath: string): string =>
  readFileSync(resolve(process.cwd(), relPath), 'utf8');

describe('Penghapusan End-to-End Browser Bridge & Smart Clipboard Watcher (#169)', () => {
  test('1. Berkas modul bridge, userscript, panduan UI, dan tes usang telah dihapus sementara urlService tetap utuh', () => {
    const obsoletePaths = [
      'src/lib/services/clipboardWatcherService.ts',
      'src/lib/services/urlInterceptorService.ts',
      'src/lib/components/settings/BrowserBridgeGuide.svelte',
      'scripts/trawangan-browser-bridge.user.js',
      'tests/clipboardWatcherService.test.ts',
      'tests/urlInterceptorService.test.ts',
    ];

    for (const relPath of obsoletePaths) {
      assert.equal(
        existsSync(resolve(process.cwd(), relPath)),
        false,
        `Berkas usang seharusnya sudah dihapus: ${relPath}`
      );
    }

    // Pastikan peluncur tautan eksternal standar tetap dipertahankan untuk Buy Me Coffee dsb.
    assert.equal(existsSync(resolve(process.cwd(), 'src/lib/services/urlService.ts')), true);
    assert.equal(existsSync(resolve(process.cwd(), 'tests/urlService.test.ts')), true);

    const statusBarSrc = readRepoFile('src/lib/components/StatusBar.svelte');
    assert.match(statusBarSrc, /openExternalUrl/);
    assert.match(statusBarSrc, /Buy Me Coffee/);
  });

  test('2. SettingsModal memakai registry kanonis, label tab system valid, serta General/Notifications/Profile/System/Help bersih dari Browser Bridge', () => {
    const settingsModalSrc = readRepoFile('src/lib/components/SettingsModal.svelte');
    const registrySrc = readRepoFile('src/lib/settings/settingsRegistry.ts');
    const i18nSrc = readRepoFile('src/lib/i18n/index.ts');

    assert.match(settingsModalSrc, /SETTINGS_GROUPS/);
    assert.match(settingsModalSrc, /getSettingsTabDef/);
    assert.match(settingsModalSrc, /\$t\(tabDef\.navKey\)/);
    assert.match(registrySrc, /navKey:\s*'settings\.navSystem'/);
    assert.match(i18nSrc, /'settings\.navSystem':\s*'Sistem & Telemetri'/);
    assert.doesNotMatch(settingsModalSrc, /Sistem & Skrip Browser/);
    assert.doesNotMatch(registrySrc, /Sistem & Skrip Browser/);
    assert.doesNotMatch(i18nSrc, /Sistem & Skrip Browser/);
    assert.match(settingsModalSrc, /system:\s*\(\)\s*=>\s*import\('\.\/settings\/SystemTab\.svelte'\)/);
    assert.match(settingsModalSrc, /<ActiveTabComp\s*\/>/);

    const generalTabSrc = readRepoFile('src/lib/components/settings/GeneralTab.svelte');
    const notificationsTabSrc = readRepoFile('src/lib/components/settings/NotificationsTab.svelte');
    const profileTabSrc = readRepoFile('src/lib/components/settings/ProfileTab.svelte');

    for (const [label, src] of [
      ['GeneralTab', generalTabSrc],
      ['NotificationsTab', notificationsTabSrc],
      ['ProfileTab', profileTabSrc]
    ] as const) {
      assert.doesNotMatch(src, /Smart Clipboard Link Sentry/, `${label} harus bersih dari Smart Clipboard Link Sentry`);
      assert.doesNotMatch(src, /clipboardWatcherEnabled/, `${label} harus bersih dari clipboardWatcherEnabled`);
      assert.doesNotMatch(src, /clipboardAutoOpen/, `${label} harus bersih dari clipboardAutoOpen`);
      assert.doesNotMatch(src, /bridge-tip-row/, `${label} harus bersih dari bridge-tip-row`);
      assert.doesNotMatch(src, /Tampermonkey/, `${label} harus bersih dari Tampermonkey`);
      assert.doesNotMatch(src, /Sistem & Skrip Browser/, `${label} harus bersih dari Sistem & Skrip Browser`);
      assert.doesNotMatch(src, /\bClipboardCheck\b|\bClipboard\b|\bExternalLink\b/, `${label} tidak boleh mengimpor ikon bridge usang`);
    }

    // Pastikan fitur non-bridge tetap utuh di lokasi kanonis barunya
    assert.match(generalTabSrc, /Zona Waktu Chart/);
    assert.match(generalTabSrc, /Market Sessions di StatusBar/);
    assert.match(generalTabSrc, /autoSaveWorkspace/);
    assert.match(notificationsTabSrc, /Notifikasi Desktop Sistem/);
    assert.match(profileTabSrc, /openSnapshotFolder/);

    const systemTabSrc = readRepoFile('src/lib/components/settings/SystemTab.svelte');
    assert.doesNotMatch(systemTabSrc, /BrowserBridgeGuide/);
    assert.match(systemTabSrc, /127\.0\.0\.1:47831/);
    assert.match(systemTabSrc, /telemetryService/);
    assert.match(systemTabSrc, /Target Rendering/);

    const helpTabSrc = readRepoFile('src/lib/components/settings/HelpTab.svelte');
    assert.doesNotMatch(helpTabSrc, /BrowserBridgeGuide/);
    assert.match(helpTabSrc, /SHORTCUT_GLOSSARY/);
    assert.match(helpTabSrc, /Pine Script v6 IDE & Backtester/);
    assert.match(helpTabSrc, /Draw by Holding \(Gesture Engine\)/);
  });

  test('3. Halaman utama (+page.svelte) menghapus watcher clipboard, listener deep-link-received, handler, dan toast UI/CSS', () => {
    const pageSrc = readRepoFile('src/routes/+page.svelte');

    assert.doesNotMatch(pageSrc, /urlInterceptorService/);
    assert.doesNotMatch(pageSrc, /ClipboardWatcherService/);
    assert.doesNotMatch(pageSrc, /\bLink2\b/);
    assert.doesNotMatch(pageSrc, /detectedChartLink/);
    assert.doesNotMatch(pageSrc, /clipboardWatcher/);
    assert.doesNotMatch(pageSrc, /deep-link-received/);
    assert.doesNotMatch(pageSrc, /handleOpenDetectedChartLink/);
    assert.doesNotMatch(pageSrc, /clipboard-sentry-toast/);
    assert.doesNotMatch(pageSrc, /slideInToast/);

    // Pastikan komponen inti, keybinding, dan animasi console drawer tetap utuh
    assert.match(pageSrc, /<Header\b/);
    assert.match(pageSrc, /<WatchlistPanel\b/);
    assert.match(pageSrc, /<StatusBar\b/);
    assert.match(pageSrc, /commandDispatcher\.attachGlobalListener/);
    assert.match(pageSrc, /@keyframes slideUp/);
  });

  test('4. Backend Rust Tauri tetap mencabut deep-link dan rust-ini sambil menjaga single_instance focus & unminimize', () => {
    const cargoToml = readRepoFile('src-tauri/Cargo.toml');
    assert.doesNotMatch(cargoToml, /tauri-plugin-deep-link/);
    assert.doesNotMatch(cargoToml, /rust-ini/);
    assert.match(cargoToml, /tauri-plugin-single-instance/);
    assert.match(cargoToml, /tauri-plugin-opener/);
    assert.match(cargoToml, /tauri-plugin-notification/);

    const tauriConf = JSON.parse(readRepoFile('src-tauri/tauri.conf.json'));
    assert.equal(tauriConf.productName, 'trawangan');
    assert.equal(tauriConf.plugins?.['deep-link'], undefined);
    assert.ok(Array.isArray(tauriConf.app?.windows));
    assert.equal(tauriConf.app?.windows?.[0]?.label, 'main');

    const libRs = readRepoFile('src-tauri/src/lib.rs');
    assert.doesNotMatch(libRs, /DeepLinkExt/);
    assert.doesNotMatch(libRs, /tauri_plugin_deep_link/);
    assert.doesNotMatch(libRs, /register_all/);
    assert.doesNotMatch(libRs, /deep-link-received/);
    assert.doesNotMatch(libRs, /trawangan:\/\//);
    assert.doesNotMatch(libRs, /\bEmitter\b/);

    // Pastikan perilaku single-instance focus & unminimize tetap terjaga via bridge::focus_main_window
    const bridgeRs = readRepoFile('src-tauri/src/bridge.rs');
    assert.match(libRs, /tauri_plugin_single_instance::init/);
    assert.match(libRs, /bridge::focus_main_window/);
    assert.match(bridgeRs, /get_webview_window\("main"\)/);
    assert.match(bridgeRs, /main_win\.set_focus\(\)/);
    assert.match(bridgeRs, /main_win\.unminimize\(\)/);
  });

  test('5. Dokumentasi domain (GLOSSARY & ADR-0007) menandai Bridge/Watcher deprecated sambil mempertahankan Unified Object Tree', () => {
    const glossary = readRepoFile('GLOSSARY.md');
    // Unified Object Tree harus tetap aktif dan tidak diberi penanda deprecated
    const uotBlock = glossary.match(/\*\*Unified Object Tree\*\*:[\s\S]*?(?=\n\n\*\*)/)?.[0] ?? '';
    assert.ok(uotBlock.length > 0, 'Entri Unified Object Tree wajib tetap ada di GLOSSARY.md');
    assert.doesNotMatch(uotBlock, /DEPRECATED|Dihapus/i);

    // Chart Deep Link Bridge, Smart Clipboard Watcher, & Multi-Provider Fallback Routing ditandai deprecated/removed
    const bridgeBlock = glossary.match(/\*\*Chart Deep Link Bridge[\s\S]*?(?=\n\n\*\*)/)?.[0] ?? '';
    const watcherBlock = glossary.match(/\*\*Smart Clipboard Watcher[\s\S]*?(?=\n\n\*\*)/)?.[0] ?? '';
    const fallbackBlock = glossary.match(/\*\*Multi-Provider Fallback Routing[\s\S]*?(?=\n\n\*\*)/)?.[0] ?? '';
    assert.match(bridgeBlock, /DEPRECATED|Dihapus/i);
    assert.match(watcherBlock, /DEPRECATED|Dihapus/i);
    assert.match(fallbackBlock, /DEPRECATED|Dihapus/i);

    // ADR-0007 tetap ada dengan nama berkas yang ditautkan dari README.md
    assert.equal(
      existsSync(resolve(process.cwd(), 'docs/adr/0007-unified-object-tree-and-browser-deep-link-bridge.md')),
      true
    );
    const adr0007 = readRepoFile('docs/adr/0007-unified-object-tree-and-browser-deep-link-bridge.md');
    assert.match(adr0007, /Unified Object Tree Architecture/);
    assert.match(adr0007, /#164|#169/);
    assert.match(adr0007, /Bagian 2[–-]5.*(Superseded|Deprecated|Dihapus)|Superseded.*Bagian 2[–-]5/i);

    const readme = readRepoFile('README.md');
    assert.match(readme, /0007-unified-object-tree-and-browser-deep-link-bridge\.md/);
  });
});
