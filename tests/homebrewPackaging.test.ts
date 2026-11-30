import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  generateReleaseManifests,
} from '../scripts/generate-release-manifests.mjs';
import {
  renderHomebrewCask,
  buildHomebrewCaskFiles,
} from '../scripts/build-homebrew-cask.mjs';

describe('Homebrew Cask Packaging Suite', () => {
  test('renderHomebrewCask mengisi versi, SHA-256, nama .dmg, serta hook postflight xattr', () => {
    const templatePath = path.resolve('packaging/homebrew/trawangan.rb.template');
    const template = fs.readFileSync(templatePath, 'utf8');
    const fakeSha = 'b'.repeat(64);

    const cask = renderHomebrewCask({
      template,
      version: 'v0.60.1',
      dmgFileName: 'trawangan_0.60.1_aarch64.dmg',
      dmgSha256: fakeSha,
    });

    assert.match(cask, /^cask "trawangan" do$/m);
    assert.match(cask, /^\s+version "0\.60\.1"$/m);
    assert.match(cask, new RegExp(`^\\s+sha256 "${fakeSha}"$`, 'm'));
    assert.match(
      cask,
      /url "https:\/\/github\.com\/KaleksananBarqi\/trawangan\/releases\/download\/v#\{version\}\/trawangan_0\.60\.1_aarch64\.dmg"/
    );
    assert.match(cask, /depends_on arch: :arm64/);
    assert.match(cask, /app "trawangan\.app"/);
    assert.match(cask, /system_command "\/usr\/bin\/xattr"/);
    assert.doesNotMatch(cask, /__VERSION__|__SHA256_ARM64__|__DMG_FILENAME__/);
  });

  test('buildHomebrewCaskFiles dan generateReleaseManifests menyertakan trawangan.rb tanpa masuk SHA256SUMS.txt', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'trawangan-homebrew-test-'));
    try {
      const dmgPath = path.join(tmpRoot, 'trawangan_0.60.1_aarch64.dmg');
      fs.writeFileSync(dmgPath, 'dummy-dmg-bytes');

      const caskOutDir = path.join(tmpRoot, 'homebrew');
      const built = buildHomebrewCaskFiles({
        tag: 'v0.60.1',
        dmgPath,
        outputDir: caskOutDir,
      });

      assert.equal(built.version, '0.60.1');
      assert.ok(fs.existsSync(built.caskPath));

      const inputDir = path.join(tmpRoot, 'release-input');
      const outputDir = path.join(tmpRoot, 'release-output');
      fs.mkdirSync(path.join(inputDir, 'dmg'), { recursive: true });
      fs.mkdirSync(path.join(inputDir, 'hb'), { recursive: true });
      fs.copyFileSync(dmgPath, path.join(inputDir, 'dmg', 'trawangan_0.60.1_aarch64.dmg'));
      fs.copyFileSync(built.caskPath, path.join(inputDir, 'hb', 'trawangan.rb'));

      const manifestResult = generateReleaseManifests({
        tag: 'v0.60.1',
        inputDir,
        outputDir,
      });

      assert.equal(manifestResult.installerCount, 1);
      assert.equal(manifestResult.auxiliaryCount, 1);
      assert.ok(fs.existsSync(path.join(outputDir, 'trawangan.rb')));

      const sums = fs.readFileSync(path.join(outputDir, 'SHA256SUMS.txt'), 'utf8');
      assert.match(sums, /trawangan_0\.60\.1_aarch64\.dmg/);
      assert.doesNotMatch(sums, /trawangan\.rb/);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
