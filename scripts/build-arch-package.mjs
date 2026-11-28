/**
 * Generator berkas `PKGBUILD` dan `.SRCINFO` Arch Linux (`trawangan-bin`) dari template resmi.
 * Menghitung checksum SHA-256 dari paket `.deb` hasil build Linux agar siap diproses oleh `makepkg` maupun AUR.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const ARCH_PACKAGE_NAME = 'trawangan-bin';
export const ARCH_PACKAGE_DESC =
  'Ultra-lightweight native crypto charting terminal powered by LuxAlgo Vela WebGL2 and PineTS';
export const ARCH_REPO_URL = 'https://github.com/KaleksananBarqi/trawangan';
export const ARCH_RUNTIME_DEPENDS = [
  'webkit2gtk-4.1',
  'gtk3',
  'libayatana-appindicator',
  'openssl',
  'librsvg',
];

const DEFAULT_TEMPLATE_PATH = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../packaging/arch/PKGBUILD.template'
);

/**
 * Menormalkan versi tag GitHub (mis. `v0.58.1`) ke format `pkgver` Arch Linux yang valid.
 * @param {string} rawVersion
 * @returns {string}
 */
export function normalizePkgver(rawVersion) {
  const clean = String(rawVersion || '')
    .trim()
    .replace(/^v/i, '')
    .replace(/-/g, '_');
  if (!clean || !/^[0-9A-Za-z._+]+$/.test(clean)) {
    throw new Error(`Format pkgver Arch Linux tidak valid: "${rawVersion}"`);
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
 * Mengisi placeholder `PKGBUILD.template` dengan versi, nama aset `.deb`, dan SHA-256.
 * @param {{ template: string; version: string; pkgrel?: string; debFileName: string; debSha256: string }} params
 * @returns {string}
 */
export function renderPkgbuild({ template, version, pkgrel = '1', debFileName, debSha256 }) {
  const pkgver = normalizePkgver(version);
  const cleanPkgrel = String(pkgrel || '1').trim();
  const cleanSha = String(debSha256 || '').trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(cleanSha)) {
    throw new Error(`SHA-256 tidak valid untuk PKGBUILD: "${debSha256}"`);
  }
  if (!debFileName || debFileName.includes('/') || debFileName.includes('\\')) {
    throw new Error(`Nama berkas .deb tidak valid: "${debFileName}"`);
  }

  return template
    .replace(/__PKGVER__/g, pkgver)
    .replace(/__PKGREL__/g, cleanPkgrel)
    .replace(/__DEB_FILENAME__/g, debFileName)
    .replace(/__SHA256_X86_64__/g, cleanSha);
}

/**
 * Menghasilkan isi berkas `.SRCINFO` standar AUR yang sinkron dengan `PKGBUILD`.
 * @param {{ version: string; pkgrel?: string; debFileName: string; debSha256: string }} params
 * @returns {string}
 */
export function generateSrcInfo({ version, pkgrel = '1', debFileName, debSha256 }) {
  const pkgver = normalizePkgver(version);
  const cleanPkgrel = String(pkgrel || '1').trim();
  const cleanSha = String(debSha256 || '').trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(cleanSha)) {
    throw new Error(`SHA-256 tidak valid untuk .SRCINFO: "${debSha256}"`);
  }

  const lines = [
    `pkgbase = ${ARCH_PACKAGE_NAME}`,
    `\tpkgdesc = ${ARCH_PACKAGE_DESC}`,
    `\tpkgver = ${pkgver}`,
    `\tpkgrel = ${cleanPkgrel}`,
    `\turl = ${ARCH_REPO_URL}`,
    `\tarch = x86_64`,
    `\tlicense = Apache-2.0`,
    `\tprovides = trawangan`,
    `\tconflicts = trawangan`,
    ...ARCH_RUNTIME_DEPENDS.map((dep) => `\tdepends = ${dep}`),
    `\toptions = !strip`,
    `\toptions = !debug`,
    `\tsource_x86_64 = ${ARCH_REPO_URL}/releases/download/v${pkgver}/${debFileName}`,
    `\tsha256sums_x86_64 = ${cleanSha}`,
    '',
    `pkgname = ${ARCH_PACKAGE_NAME}`,
    '',
  ];

  return lines.join('\n');
}

/**
 * Menghasilkan berkas `PKGBUILD` dan `.SRCINFO` ke direktori target.
 * @param {{ tag: string; debPath?: string; debFileName?: string; sha256?: string; pkgrel?: string; templatePath?: string; outputDir: string }} params
 */
export function buildArchPackagingFiles({
  tag,
  debPath,
  debFileName,
  sha256,
  pkgrel = '1',
  templatePath = DEFAULT_TEMPLATE_PATH,
  outputDir,
}) {
  const version = normalizePkgver(tag);
  const resolvedDebName = debFileName || (debPath ? path.basename(debPath) : `trawangan_${version}_amd64.deb`);
  const debSha256 = sha256 ? sha256.trim().toLowerCase() : debPath ? computeSha256Hex(debPath) : '';

  if (!debSha256) {
    throw new Error('Wajib menyertakan --deb <path> atau --sha256 <hex> untuk membuat PKGBUILD.');
  }

  const template = fs.readFileSync(templatePath, 'utf8');
  const pkgbuildContent = renderPkgbuild({
    template,
    version,
    pkgrel,
    debFileName: resolvedDebName,
    debSha256,
  });
  const srcInfoContent = generateSrcInfo({
    version,
    pkgrel,
    debFileName: resolvedDebName,
    debSha256,
  });

  fs.mkdirSync(outputDir, { recursive: true });
  const pkgbuildPath = path.join(outputDir, 'PKGBUILD');
  const srcInfoPath = path.join(outputDir, '.SRCINFO');
  fs.writeFileSync(pkgbuildPath, pkgbuildContent, 'utf8');
  fs.writeFileSync(srcInfoPath, srcInfoContent, 'utf8');

  return {
    version,
    pkgrel: String(pkgrel || '1').trim(),
    debFileName: resolvedDebName,
    debSha256,
    pkgbuildPath,
    srcInfoPath,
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
  const outputDir = args.output || 'arch-build';
  const debPath = args.deb;
  const sha256 = args.sha256;
  const pkgrel = args.pkgrel || '1';
  const templatePath = args.template || DEFAULT_TEMPLATE_PATH;

  if (!tag || (!debPath && !sha256)) {
    console.error(
      'Penggunaan: node scripts/build-arch-package.mjs --tag <vX.Y.Z> --deb <path-ke-deb> [--output <dir>] [--pkgrel 1]'
    );
    process.exit(1);
  }

  const result = buildArchPackagingFiles({
    tag,
    debPath,
    debFileName: args['deb-name'],
    sha256,
    pkgrel,
    templatePath,
    outputDir,
  });

  console.log(
    `Arch packaging generated: ${result.pkgbuildPath} & ${result.srcInfoPath} (pkgver=${result.version}, sha256=${result.debSha256.slice(0, 12)}...)`
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
