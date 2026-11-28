import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isInstallerAsset,
  generateReleaseManifests,
} from '../scripts/generate-release-manifests.mjs';
import {
  ARCH_RUNTIME_DEPENDS,
  renderPkgbuild,
  generateSrcInfo,
  buildArchPackagingFiles,
} from '../scripts/build-arch-package.mjs';

describe('Arch Linux Packaging & Release Manifests Suite (#253)', () => {
  test('isInstallerAsset dan generateReleaseManifests menyertakan .pkg.tar.zst di SHA256SUMS.txt serta menyalin PKGBUILD/.SRCINFO', () => {
    assert.equal(isInstallerAsset('trawangan-bin-0.58.1-1-x86_64.pkg.tar.zst'), true);
    assert.equal(isInstallerAsset('PKGBUILD'), false);
    assert.equal(isInstallerAsset('.SRCINFO'), false);

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'trawangan-manifest-test-'));
    try {
      const inputDir = path.join(tmpRoot, 'input');
      const outputDir = path.join(tmpRoot, 'output');
      fs.mkdirSync(path.join(inputDir, 'arch'), { recursive: true });
      fs.mkdirSync(path.join(inputDir, 'appimage'), { recursive: true });

      fs.writeFileSync(
        path.join(inputDir, 'arch', 'trawangan-bin-0.58.1-1-x86_64.pkg.tar.zst'),
        'fake-zst-package-bytes'
      );
      fs.writeFileSync(path.join(inputDir, 'arch', 'PKGBUILD'), 'pkgname=trawangan-bin\n');
      fs.writeFileSync(path.join(inputDir, 'arch', '.SRCINFO'), 'pkgbase = trawangan-bin\n');
      fs.writeFileSync(path.join(inputDir, 'appimage', 'trawangan_0.58.1_amd64.AppImage'), 'fake-appimage');
      fs.writeFileSync(path.join(inputDir, 'appimage', 'trawangan_0.58.1_amd64.AppImage.sig'), 'SIG_APPIMAGE');

      const result = generateReleaseManifests({
        tag: 'v0.58.1',
        inputDir,
        outputDir,
      });

      assert.equal(result.installerCount, 2);
      assert.ok(fs.existsSync(path.join(outputDir, 'trawangan-bin-0.58.1-1-x86_64.pkg.tar.zst')));
      assert.ok(fs.existsSync(path.join(outputDir, 'PKGBUILD')));
      assert.ok(fs.existsSync(path.join(outputDir, '.SRCINFO')));

      const sums = fs.readFileSync(path.join(outputDir, 'SHA256SUMS.txt'), 'utf8');
      assert.match(sums, /trawangan-bin-0\.58\.1-1-x86_64\.pkg\.tar\.zst/);
      assert.match(sums, /trawangan_0\.58\.1_amd64\.AppImage/);
      assert.doesNotMatch(sums, /PKGBUILD/);
      assert.doesNotMatch(sums, /\.SRCINFO/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  test('renderPkgbuild & generateSrcInfo menghasilkan PKGBUILD dan .SRCINFO valid untuk trawangan-bin', () => {
    const templatePath = path.resolve('packaging/arch/PKGBUILD.template');
    const template = fs.readFileSync(templatePath, 'utf8');
    const fakeSha = 'a'.repeat(64);

    const pkgbuild = renderPkgbuild({
      template,
      version: 'v0.58.1',
      pkgrel: '1',
      debFileName: 'trawangan_0.58.1_amd64.deb',
      debSha256: fakeSha,
    });

    assert.match(pkgbuild, /^pkgname=trawangan-bin$/m);
    assert.match(pkgbuild, /^pkgver=0\.58\.1$/m);
    assert.match(pkgbuild, /^pkgrel=1$/m);
    for (const dep of ARCH_RUNTIME_DEPENDS) {
      assert.ok(pkgbuild.includes(dep), `PKGBUILD harus menyertakan dependensi ${dep}`);
    }
    assert.match(
      pkgbuild,
      /https:\/\/github\.com\/KaleksananBarqi\/trawangan\/releases\/download\/v\$\{pkgver\}\/trawangan_0\.58\.1_amd64\.deb/
    );
    assert.ok(pkgbuild.includes(fakeSha));
    assert.doesNotMatch(pkgbuild, /__PKGVER__|__PKGREL__|__DEB_FILENAME__|__SHA256_X86_64__/);

    const srcInfo = generateSrcInfo({
      version: '0.58.1',
      pkgrel: '1',
      debFileName: 'trawangan_0.58.1_amd64.deb',
      debSha256: fakeSha,
    });

    assert.match(srcInfo, /^pkgbase = trawangan-bin$/m);
    assert.match(srcInfo, /^pkgname = trawangan-bin$/m);
    assert.match(srcInfo, /^\tpkgver = 0\.58\.1$/m);
    assert.match(srcInfo, /^\tdepends = webkit2gtk-4\.1$/m);
    assert.match(srcInfo, /^\tprovides = trawangan$/m);
    assert.match(srcInfo, /^\tconflicts = trawangan$/m);
    assert.match(
      srcInfo,
      /^\tsource_x86_64 = https:\/\/github\.com\/KaleksananBarqi\/trawangan\/releases\/download\/v0\.58\.1\/trawangan_0\.58\.1_amd64\.deb$/m
    );
    assert.match(srcInfo, new RegExp(`^\\tsha256sums_x86_64 = ${fakeSha}$`, 'm'));
  });

  test('buildArchPackagingFiles menghitung SHA-256 dari berkas .deb dan menulis PKGBUILD + .SRCINFO', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'trawangan-arch-build-'));
    try {
      const debPath = path.join(tmpRoot, 'trawangan_0.58.1_amd64.deb');
      fs.writeFileSync(debPath, 'dummy-deb-payload');
      const outputDir = path.join(tmpRoot, 'out');

      const result = buildArchPackagingFiles({
        tag: 'v0.58.1',
        debPath,
        outputDir,
      });

      assert.equal(result.version, '0.58.1');
      assert.equal(result.debFileName, 'trawangan_0.58.1_amd64.deb');
      assert.match(result.debSha256, /^[a-f0-9]{64}$/);
      assert.ok(fs.existsSync(result.pkgbuildPath));
      assert.ok(fs.existsSync(result.srcInfoPath));

      const writtenPkgbuild = fs.readFileSync(result.pkgbuildPath, 'utf8');
      const writtenSrcInfo = fs.readFileSync(result.srcInfoPath, 'utf8');
      assert.ok(writtenPkgbuild.includes(result.debSha256));
      assert.ok(writtenSrcInfo.includes(result.debSha256));
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
