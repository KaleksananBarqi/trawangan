/**
 * Generator berkas Homebrew Cask (`trawangan.rb`) dari template resmi.
 * Menghitung checksum SHA-256 dari paket `.dmg` Apple Silicon agar siap dipakai di tap `KaleksananBarqi/homebrew-tap`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const HOMEBREW_TAP_REPO = 'KaleksananBarqi/homebrew-tap';
export const HOMEBREW_CASK_TOKEN = 'trawangan';
export const HOMEBREW_INSTALL_COMMAND = 'brew install --cask KaleksananBarqi/tap/trawangan';

const DEFAULT_TEMPLATE_PATH = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../packaging/homebrew/trawangan.rb.template'
);

/**
 * Menormalkan versi tag GitHub (mis. `v0.60.1`) ke string versi Homebrew Cask.
 * @param {string} rawVersion
 * @returns {string}
 */
export function normalizeCaskVersion(rawVersion) {
  const clean = String(rawVersion || '')
    .trim()
    .replace(/^v/i, '');
  if (!clean || !/^[0-9A-Za-z._-]+$/.test(clean)) {
    throw new Error(`Format versi Homebrew Cask tidak valid: "${rawVersion}"`);
  }
  return clean;
}

/**
 * Menghitung digest SHA-256 hex (huruf kecil) untuk berkas lokal.
 * @param {string} filePath
 * @returns {string}
 */
export function computeSha256Hex(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * Mengisi placeholder `trawangan.rb.template` dengan versi, nama berkas `.dmg`, dan SHA-256.
 * @param {{ template: string; version: string; dmgFileName: string; dmgSha256: string }} params
 * @returns {string}
 */
export function renderHomebrewCask({ template, version, dmgFileName, dmgSha256 }) {
  const cleanVersion = normalizeCaskVersion(version);
  const cleanSha = String(dmgSha256 || '').trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(cleanSha)) {
    throw new Error(`SHA-256 tidak valid untuk Homebrew Cask: "${dmgSha256}"`);
  }
  if (!dmgFileName || dmgFileName.includes('/') || dmgFileName.includes('\\')) {
    throw new Error(`Nama berkas .dmg tidak valid: "${dmgFileName}"`);
  }

  return template
    .replace(/__VERSION__/g, cleanVersion)
    .replace(/__DMG_FILENAME__/g, dmgFileName)
    .replace(/__SHA256_ARM64__/g, cleanSha);
}

/**
 * Menghasilkan berkas `trawangan.rb` ke direktori target.
 * @param {{ tag: string; dmgPath?: string; dmgFileName?: string; sha256?: string; templatePath?: string; outputDir: string }} params
 */
export function buildHomebrewCaskFiles({
  tag,
  dmgPath,
  dmgFileName,
  sha256,
  templatePath = DEFAULT_TEMPLATE_PATH,
  outputDir,
}) {
  const version = normalizeCaskVersion(tag);
  const resolvedDmgName =
    dmgFileName || (dmgPath ? path.basename(dmgPath) : `trawangan_${version}_aarch64.dmg`);
  const dmgSha256 = sha256 ? sha256.trim().toLowerCase() : dmgPath ? computeSha256Hex(dmgPath) : '';

  if (!dmgSha256) {
    throw new Error('Wajib menyertakan --dmg <path> atau --sha256 <hex> untuk membuat Cask Homebrew.');
  }

  const template = fs.readFileSync(templatePath, 'utf8');
  const caskContent = renderHomebrewCask({
    template,
    version,
    dmgFileName: resolvedDmgName,
    dmgSha256,
  });

  fs.mkdirSync(outputDir, { recursive: true });
  const caskPath = path.join(outputDir, `${HOMEBREW_CASK_TOKEN}.rb`);
  fs.writeFileSync(caskPath, caskContent, 'utf8');

  return {
    version,
    dmgFileName: resolvedDmgName,
    dmgSha256,
    caskPath,
  };
}

/**
 * @param {string[]} argv
 * @returns {Record<string, string | undefined>}
 */
function parseCliArgs(argv) {
  /** @type {Record<string, string | undefined>} */
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      args[token.slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const tag = args.tag || args.version;
  const outputDir = args.output || 'homebrew-build';
  const dmgPath = args.dmg;
  const dmgFileName = args['dmg-name'];
  const sha256 = args.sha256;
  const templatePath = args.template || DEFAULT_TEMPLATE_PATH;

  if (!tag || (!dmgPath && !sha256)) {
    console.error(
      'Penggunaan: node scripts/build-homebrew-cask.mjs --tag <vX.Y.Z> (--dmg <path-ke-dmg> | --sha256 <hex>) [--dmg-name <nama>] [--output <dir>]'
    );
    process.exit(1);
  }

  const result = buildHomebrewCaskFiles({
    tag,
    dmgPath,
    dmgFileName,
    sha256,
    templatePath,
    outputDir,
  });

  console.log(
    `Homebrew Cask dibuat untuk v${result.version}: ${result.caskPath} (SHA-256 ${result.dmgSha256.slice(0, 12)}...)`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
