// Pengujian struktural, kontrak UI, aksesibilitas, dan kompilasi Svelte untuk MarketSessionsPill (QT Cycle Clock)
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compile } from 'svelte/compiler';

const componentPath = path.resolve(
  process.cwd(),
  'src/lib/components/statusbar/MarketSessionsPill.svelte'
);

function readComponentSource(): string {
  return fs.readFileSync(componentPath, 'utf8');
}

function extractScriptBlock(source: string): string {
  const match = source.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(match, 'MarketSessionsPill.svelte harus memiliki blok <script>');
  return match[1];
}

function extractStyleBlock(source: string): string {
  const match = source.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  assert.ok(match, 'MarketSessionsPill.svelte harus memiliki blok <style>');
  return match[1];
}

function extractTemplateBlock(source: string): string {
  return source
    .replace(/<script[^>]*>[\s\S]*?<\/script>/, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/, '')
    .trim();
}

describe('MarketSessionsPill — QT Cycle Clock UI/UX & Neo-Quant Tonal Shell', () => {
  describe('1. Kontrak Props, Default, dan Zero-Overhead Guard', () => {
    test('mendefinisikan props showQuarterlyTheory (default true) dan onToggleQuarterlyTheory', () => {
      const script = extractScriptBlock(readComponentSource());

      assert.match(script, /showQuarterlyTheory\?:\s*boolean;/);
      assert.match(script, /onToggleQuarterlyTheory\?:\s*\(next:\s*boolean\)\s*=>\s*void;/);
      assert.match(
        script,
        /showQuarterlyTheory\s*=\s*true/,
        'Default showQuarterlyTheory harus bernilai true'
      );
      assert.match(
        script,
        /import\s*\{[\s\S]*getQuarterlyTheorySummary[\s\S]*\}\s*from\s*['"]\.\.\/\.\.\/services\/quarterlyTheoryService['"]/,
        'Harus mengimpor getQuarterlyTheorySummary dari quarterlyTheoryService'
      );
    });

    test('hanya memanggil getQuarterlyTheorySummary saat showQuarterlyTheory bernilai true (zero overhead)', () => {
      const script = extractScriptBlock(readComponentSource());

      assert.match(
        script,
        /const\s+qtSummary\s*=\s*\$derived\(\s*showQuarterlyTheory\s*\?\s*getQuarterlyTheorySummary\(effectiveNow,\s*referenceTz\)\s*:\s*null\s*\)/,
        'qtSummary harus di-guard dengan ternary showQuarterlyTheory agar nol overhead saat QT mati'
      );
    });

    test('memaksa tab aktif ke exchanges saat showQuarterlyTheory dimatikan', () => {
      const script = extractScriptBlock(readComponentSource());

      assert.match(script, /let\s+activeTab\s*=\s*\$state<'qt'\s*\|\s*'exchanges'>\('qt'\)/);
      assert.match(
        script,
        /const\s+effectiveTab\s*=\s*\$derived(?:<'qt'\s*\|\s*'exchanges'>)?\(\s*showQuarterlyTheory\s*\?\s*activeTab\s*:\s*'exchanges'\s*\)/,
        'effectiveTab harus memaksa exchanges saat showQuarterlyTheory false'
      );
    });
  });

  describe('2. Footer Pill & Hover Card (QT-first vs Exchange Hours Fallback)', () => {
    test('footer pill beralih bersih antara mini-track/teks QT dan Exchange Hours', () => {
      const template = extractTemplateBlock(readComponentSource());

      assert.match(template, /qtSummary\.dailySegments24h/, 'Mini-track harus merender segmen 24h QT saat aktif');
      assert.match(template, /qtSummary\.nowCursorPct/, 'Kursor mini-track QT harus memakai qtSummary.nowCursorPct');
      assert.match(template, /qtSummary\.pillText/, 'Label pill QT harus menampilkan qtSummary.pillText');
      assert.match(
        template,
        /summary\.featuredSession\.timelineSegments24h/,
        'Fallback Exchange Hours harus tetap merender segmen featuredSession'
      );
      assert.match(
        template,
        /summary\.featuredPillText/,
        'Fallback Exchange Hours harus tetap menampilkan summary.featuredPillText'
      );
    });

    test('hover card merender strip QT 24 jam + timelineMarkers24h di atas baris bursa saat QT aktif', () => {
      const template = extractTemplateBlock(readComponentSource());

      const qtStripIdx = template.indexOf('qt-timeline-row');
      const exchangeLoopIdx = template.indexOf('{#each summary.sessions as session');
      assert.ok(qtStripIdx !== -1, 'Hover card harus memiliki baris strip .qt-timeline-row');
      assert.ok(exchangeLoopIdx !== -1, 'Hover card harus tetap merender baris bursa');
      assert.ok(
        qtStripIdx < exchangeLoopIdx,
        'Strip QT 24 jam harus berada di atas baris bursa (New York / London / Tokyo)'
      );
      assert.match(template, /qtSummary\.timelineMarkers24h/, 'Strip QT harus merender True Opens / Macro / SB markers');
      assert.match(template, /marker\.kind\s*===\s*'true_open'/, 'Harus membedakan tick True Open');
      assert.match(template, /getQtStripLabel\(qtSummary\)/, 'Sisi kanan strip QT harus menampilkan label ringkas');
      assert.match(
        template,
        /class="cursor-overlay-grid"/,
        'Hover card harus memakai satu overlay grid kontinu untuk kursor vertikal'
      );
      const cursorMatches = template.match(/class="now-cursor-line"/g) ?? [];
      assert.equal(
        cursorMatches.length,
        1,
        'Hover card hanya boleh memiliki 1 elemen .now-cursor-line kontinu lintas semua baris'
      );
      assert.match(template, /left:\s*\{activeNowCursorPct\}%/, 'Kursor kontinu harus memakai activeNowCursorPct');
    });
  });

  describe('3. Popover Detail (Segmented Control, 3 Blok QT, Exchanges, Toggle Footer)', () => {
    test('header popover memuat jam live Local · NY (EST/EDT) · UTC dan segmented control kondisional', () => {
      const template = extractTemplateBlock(readComponentSource());

      assert.match(template, /Local \{localClock\.time\}/);
      assert.match(template, /NY \{nyClockDisplay\.time\} \(\{nyClockDisplay\.tzCode\}\)/);
      assert.match(template, /UTC \{utcClock\.time\}/);

      assert.match(template, /role="dialog"/, 'Popover harus memiliki role="dialog"');
      assert.match(template, /role="tablist"/, 'Segmented control harus memiliki role="tablist"');
      assert.match(template, /role="tab"/, 'Tombol segmented control harus memiliki role="tab"');
      assert.match(template, /aria-selected=\{effectiveTab === 'qt'\}/);
      assert.match(template, /aria-selected=\{effectiveTab === 'exchanges'\}/);
      assert.match(template, /QT Cycles/);
      assert.match(template, /Exchanges/);
      assert.match(
        template,
        /\{#if showQuarterlyTheory && qtSummary\}[\s\S]*?role="tablist"/,
        'Segmented control hanya tampil saat showQuarterlyTheory aktif'
      );
    });

    test('tab QT Cycles memuat Hero Now & Next, 7-Layer Fractal Stack, dan Upcoming milestones', () => {
      const template = extractTemplateBlock(readComponentSource());

      assert.match(template, /role="tabpanel"/, 'Konten tab aktif harus memiliki role="tabpanel"');
      assert.match(
        template,
        /id="ms-panel-exchanges"[\s\S]*?role=\{showQuarterlyTheory \? 'tabpanel' : undefined\}/,
        '#ms-panel-exchanges hanya boleh memiliki role="tabpanel" saat tablist tampil'
      );
      assert.match(
        template,
        /id="ms-panel-exchanges"[\s\S]*?aria-labelledby=\{showQuarterlyTheory \? 'ms-tab-exchanges' : undefined\}/,
        '#ms-panel-exchanges hanya boleh memiliki aria-labelledby saat tablist tampil'
      );
      assert.match(template, /class="qt-hero-card"/, 'Tab QT Cycles harus memiliki Hero card');
      assert.match(template, /qtSummary\.activeWindows/, 'Hero card harus menampilkan badge activeWindows');
      assert.match(
        template,
        /\{qtSummary\.nextTransitionSummary\}/,
        'Hero card harus merender qtSummary.nextTransitionSummary langsung'
      );
      assert.match(template, /qtSummary\.upcomingMilestones\[0\]/, 'Hero card harus menjaga referensi upcomingMilestones[0] untuk aria context');

      assert.match(template, /class="qt-layers-card"/, 'Tab QT Cycles harus memiliki blok 7-Layer Fractal Stack');
      assert.match(template, /\{#each qtSummary\.layers as layer \(layer\.id\)\}/);
      assert.match(template, /layer\.badgeText/);
      assert.match(template, /layer\.remainingText/);
      assert.match(template, /layer\.progressRatio/);

      assert.match(template, /class="qt-upcoming-card"/, 'Tab QT Cycles harus memiliki blok Upcoming milestones');
      assert.match(template, /\{#each qtSummary\.upcomingMilestones\.slice\(0, 5\) as milestone \(milestone\.id\)\}/);
      assert.match(template, /milestone\.refTimeText/);
      assert.match(template, /milestone\.nyTimeText/);
      assert.match(template, /milestone\.countdownText/);
    });

    test('footer popover menyediakan tombol toggle cepat QT Cycles dan tombol Hide from footer', () => {
      const script = extractScriptBlock(readComponentSource());
      const template = extractTemplateBlock(readComponentSource());

      assert.match(
        script,
        /onToggleQuarterlyTheory\?\.\(next\)/,
        'Handler toggle footer harus memanggil onToggleQuarterlyTheory?.(!showQuarterlyTheory)'
      );
      assert.match(
        template,
        /aria-pressed=\{showQuarterlyTheory\}/,
        'Tombol toggle QT Cycles di footer harus memiliki aria-pressed'
      );
      assert.match(template, /QT Cycles:\s*\{showQuarterlyTheory \? 'ON' : 'OFF'\}/);
      assert.match(template, /Hide from footer/);
    });
  });

  describe('4. Kepatuhan Neo-Quant Tonal Shell (DESIGN.md), Dual-Theme, & Aksesibilitas', () => {
    test('memakai token tonal, radius DESIGN.md, font mono-nums, dan :focus-visible tanpa #737373 maupun em dash UI', () => {
      const source = readComponentSource();
      const style = extractStyleBlock(source);
      const template = extractTemplateBlock(source);

      // Tidak memakai #737373 pada CSS komponen
      assert.doesNotMatch(style, /#737373/i, 'Dilarang memakai #737373 yang gagal WCAG AA normal');

      // Kursor track harus theme-aware, bukan hardcoded #ffffff
      assert.doesNotMatch(style, /background-color:\s*#ffffff/i, 'Kursor track harus memakai var(--text-main), bukan #ffffff');
      assert.match(style, /var\(--text-main/);

      // Badge Okabe-Ito memakai color-mix untuk keterbacaan dark & light mode
      assert.match(style, /color-mix\(/, 'Badge Okabe-Ito harus memakai color-mix agar terbaca di tema gelap & terang');

      // Fokus keyboard terlihat & manajemen fokus tab Arrow/Home/End
      assert.match(style, /:focus-visible\s*\{[\s\S]*?outline:\s*1\.5px solid var\(--border-focus\)/);
      const script = extractScriptBlock(source);
      assert.match(script, /let\s+qtTabBtn\s*=\s*\$state<HTMLButtonElement\s*\|\s*null>\(null\)/);
      assert.match(script, /let\s+exchangesTabBtn\s*=\s*\$state<HTMLButtonElement\s*\|\s*null>\(null\)/);
      assert.match(script, /targetBtn\?\.focus\(\)/, 'handleTabKeydown harus memindahkan fokus ke tab tujuan');
      assert.match(script, /import\s*\{\s*tr\s*\}\s*from\s*'\.\.\/\.\.\/i18n'/, 'Harus mengimpor tr dari ../../i18n');
      assert.match(template, /\$tr\(/, 'Copy aksesibilitas dan tooltip harus dilokalkan lewat $tr(');
      assert.match(template, /bind:this=\{qtTabBtn\}/);
      assert.match(template, /bind:this=\{exchangesTabBtn\}/);
      assert.match(template, /getActiveWindowBadgeClass\(win\.kind\)/, 'Harus memakai helper getActiveWindowBadgeClass');

      // Token skala tipografi (--font-size-*) tanpa nilai hardcoded px
      assert.match(style, /var\(--font-size-2xs/);
      assert.match(style, /var\(--font-size-xs/);
      assert.match(style, /var\(--font-size-sm/);
      assert.match(style, /var\(--font-size-base/);
      assert.doesNotMatch(
        style,
        /font-size:\s*(?:8\.5|9|9\.5|10|10\.5|11)px/,
        'Tidak boleh ada font-size hardcoded 8.5px/9px/9.5px/10px/10.5px/11px'
      );

      // Lebar hover card 356px & popover 360px sesuai spec
      assert.match(style, /\.timeline-hover-card\s*\{[\s\S]*?width:\s*356px/);
      assert.match(style, /\.sessions-popover\s*\{[\s\S]*?width:\s*360px/);

      // Radius DESIGN.md
      assert.match(style, /var\(--radius-sm,\s*5px\)/);
      assert.match(style, /var\(--radius-lg,\s*8px\)/);

      // Tipografi tabular mono-nums
      assert.match(template, /mono-nums/);
      assert.match(style, /var\(--font-ui/);
      assert.match(style, /var\(--font-code/);

      // Reduced motion lock
      assert.match(style, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

      // Bebas karakter em dash (U+2014) di teks UI template
      assert.doesNotMatch(template, /\u2014/, 'Teks UI template tidak boleh mengandung em dash (U+2014)');
    });

    test('komponen dapat dikompilasi oleh svelte/compiler tanpa error', () => {
      const source = readComponentSource();
      const compiled = compile(source, {
        filename: 'MarketSessionsPill.svelte',
        generate: 'client',
      });
      assert.ok(compiled.js.code.length > 0, 'Hasil kompilasi Svelte JS tidak boleh kosong');
    });
  });
});
