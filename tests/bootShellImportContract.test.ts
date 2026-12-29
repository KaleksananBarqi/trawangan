// Kontrak statis eager import jalur cold boot `+page.svelte` (Plan P4).
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const FORBIDDEN_STATIC_VALUE_IMPORTS = [
  'snapshotComposer',
  'chartSnapshotService',
  'chartCsvExportService',
  'pineValidationService',
  'tradingViewBridgeService',
  'mcpBridgeService',
  'mcpHostAdapter',
] as const;

interface ParsedStaticImport {
  raw: string;
  specifier: string;
  hasRuntimeBinding: boolean;
}

/** Mengekstrak seluruh pernyataan `import` statis dari blok `<script>` utama. */
function parseStaticImports(svelteSource: string): ParsedStaticImport[] {
  const scriptMatch = svelteSource.match(/<script\b[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Blok <script> tidak ditemukan di src/routes/+page.svelte');
  const scriptBody = scriptMatch[1];

  const results: ParsedStaticImport[] = [];
  const importRegex = /(?:^|\n)\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;/g;

  for (const match of scriptBody.matchAll(importRegex)) {
    const raw = match[0].trim();
    const clause = match[1].trim();
    const specifier = match[2];

    if (clause.startsWith('type ')) {
      results.push({ raw, specifier, hasRuntimeBinding: false });
      continue;
    }

    const namedOnlyMatch = clause.match(/^\{([\s\S]*)\}$/);
    if (namedOnlyMatch) {
      const members = namedOnlyMatch[1]
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
      const hasValueMember = members.some((member) => !/^type\s+/.test(member));
      results.push({ raw, specifier, hasRuntimeBinding: hasValueMember });
      continue;
    }

    results.push({ raw, specifier, hasRuntimeBinding: true });
  }

  return results;
}

describe('Kontrak Import Cold Boot `+page.svelte` (P4)', () => {
  const pageSource = readFileSync(resolve(process.cwd(), 'src/routes/+page.svelte'), 'utf8');
  const staticImports = parseStaticImports(pageSource);

  for (const moduleName of FORBIDDEN_STATIC_VALUE_IMPORTS) {
    test(`tidak memiliki static value import ke ${moduleName}`, () => {
      const violations = staticImports.filter(
        (imp) =>
          imp.hasRuntimeBinding &&
          (imp.specifier.endsWith(`/${moduleName}`) || imp.specifier.includes(`/${moduleName}.`))
      );

      assert.deepEqual(
        violations.map((v) => v.raw),
        [],
        `Ditemukan static value import terlarang ke "${moduleName}" di src/routes/+page.svelte`
      );
    });
  }

  test('memakai dynamic import() untuk snapshot, CSV export, dan TradingView loopback bridge', () => {
    assert.match(pageSource, /import\(\s*['"]\.\.\/lib\/services\/snapshotComposer['"]\s*\)/);
    assert.match(pageSource, /import\(\s*['"]\.\.\/lib\/services\/chartCsvExportService['"]\s*\)/);
    assert.match(pageSource, /import\(\s*['"]\.\.\/lib\/services\/tradingViewBridgeService['"]\s*\)/);
  });

  test('memakai mcpBootFacade dan tidak lagi memanggil mcpBridge / createMcpBridgeHost langsung', () => {
    assert.match(pageSource, /from\s+['"]\.\.\/lib\/services\/mcpBootFacade['"]/);
    assert.doesNotMatch(pageSource, /\bmcpBridge\./);
    assert.doesNotMatch(pageSource, /\bcreateMcpBridgeHost\s*\(/);
    assert.doesNotMatch(pageSource, /\bclearMcpDrawingsOnCanvas\s*\(/);
  });
});
