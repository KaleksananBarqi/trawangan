import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

import {
  LEGACY_PATCH_MARKER_V1,
  PATCH_MARKER,
  EXPECTED_VELA_VERSION,
  applyVelaTextPatch,
  verifyVelaTextPatch,
} from '../scripts/patch-vela-drawing-text.mjs';

const SCRIPT_PATH = path.resolve(process.cwd(), 'scripts/patch-vela-drawing-text.mjs');

/**
 * Mencari direktori root `node_modules/@luxalgo/vela` yang tersedia
 * (lokal di workspace saat ini atau repo utama saat berjalan di git worktree).
 */
function findVelaDir(): string {
  const localDir = path.resolve(process.cwd(), 'node_modules/@luxalgo/vela');
  if (fs.existsSync(path.join(localDir, 'dist/chunk-HMHA733L.js'))) {
    return localDir;
  }
  const commonGitDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
    encoding: 'utf8',
  }).trim();
  const mainRepoRoot = path.dirname(path.resolve(process.cwd(), commonGitDir));
  const fallbackDir = path.join(mainRepoRoot, 'node_modules/@luxalgo/vela');
  if (fs.existsSync(path.join(fallbackDir, 'dist/chunk-HMHA733L.js'))) {
    return fallbackDir;
  }
  throw new Error('Tidak dapat menemukan node_modules/@luxalgo/vela/dist/chunk-HMHA733L.js');
}

const VELA_DIR = findVelaDir();
const VELA_CHUNK_SOURCE = fs.readFileSync(path.join(VELA_DIR, 'dist/chunk-HMHA733L.js'), 'utf8');

/**
 * Mengekstrak potongan fungsi dari sumber hasil patch agar unit test memverifikasi
 * kode JS aktual yang disuntikkan ke dalam `@luxalgo/vela`.
 */
function extractBlock(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Marker awal tidak ditemukan: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Marker akhir tidak ditemukan: ${endMarker}`);
  return source.slice(start, end);
}

function loadPatchedRuntime(patchedSource: string) {
  const helpersTop = extractBlock(
    patchedSource,
    'function uprightLineAngle(x1, y1, x2, y2)',
    '// src/renderers/shared/DrawingSceneRenderer.ts'
  );
  const layoutBlock = extractBlock(
    patchedSource,
    'function normalizeLabelHAlign(',
    '// src/renderers/native/drawings/DrawingHitTester.ts'
  );
  const paintLabelBlock = extractBlock(
    patchedSource,
    'paintLabel(ctx, d, proj, theme) {',
    '/** Frame a plain text label'
  );
  const dblClickBlock = extractBlock(
    patchedSource,
    'dblClick(x, y) {',
    '/** Keyboard pre-empt:'
  );

  const factory = new Function(`
    ${helpersTop}
    ${layoutBlock}
    const painterProto = {
      targets: {},
      paintedFrames: [],
      paintTextFrame(...args) { this.paintedFrames.push(args); },
      ${paintLabelBlock}
    };
    const makeController = (deps) => ({
      interaction: { finishPlacing: () => false },
      drawings: deps.drawings ?? [],
      deps: { projector: () => deps.proj },
      overlayHost: deps.overlayHost ?? null,
      editCalls: [],
      editTextInline(id) { this.editCalls.push(id); },
      ${dblClickBlock}
    });
    const topDrawingAt = (drawings, x, y, proj, tol) =>
      drawings.find((d) => d._hit) ?? null;
    const isInlineEditable = (d) => Boolean(d && (d.type === 'text' || d.type === 'callout'));
    const HIT_TOLERANCE = 6;
    return {
      namedFontSize,
      resolveTextFontSize,
      wrapTextLines,
      resolveTextBackgroundFill,
      labelLineHeight,
      labelLayout,
      painterProto,
      makeController,
    };
  `);

  return factory();
}

interface FakeCtxOp {
  op: string;
  args: unknown[];
  state: Record<string, unknown>;
}

interface FakeCtx extends Record<string, unknown> {
  ops: FakeCtxOp[];
}

function createFakeCtx(opts?: { charWidth?: number; hasRoundRect?: boolean }): FakeCtx {
  const charWidth = opts?.charWidth ?? 8;
  const ops: FakeCtxOp[] = [];
  const stack: Array<Record<string, unknown>> = [];
  const state: Record<string, unknown> = {
    font: '14px sans-serif',
    textBaseline: 'alphabetic',
    textAlign: 'left',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
  };

  const ctx: FakeCtx = {
    ops,
    save() {
      stack.push({ ...state });
      ops.push({ op: 'save', args: [], state: { ...state } });
    },
    restore() {
      Object.assign(state, stack.pop() ?? {});
      ops.push({ op: 'restore', args: [], state: { ...state } });
    },
    beginPath() {
      ops.push({ op: 'beginPath', args: [], state: { ...state } });
    },
    rect(...args: unknown[]) {
      ops.push({ op: 'rect', args, state: { ...state } });
    },
    clip() {
      ops.push({ op: 'clip', args: [], state: { ...state } });
    },
    translate(...args: unknown[]) {
      ops.push({ op: 'translate', args, state: { ...state } });
    },
    rotate(...args: unknown[]) {
      ops.push({ op: 'rotate', args, state: { ...state } });
    },
    fill() {
      ops.push({ op: 'fill', args: [], state: { ...state } });
    },
    stroke() {
      ops.push({ op: 'stroke', args: [], state: { ...state } });
    },
    setLineDash(...args: unknown[]) {
      ops.push({ op: 'setLineDash', args, state: { ...state } });
    },
    fillText(...args: unknown[]) {
      ops.push({ op: 'fillText', args, state: { ...state } });
    },
    measureText(s: string) {
      return { width: String(s).length * charWidth };
    },
  };

  if (opts?.hasRoundRect !== false) {
    ctx.roundRect = (...args: unknown[]) => {
      ops.push({ op: 'roundRect', args, state: { ...state } });
    };
  }

  for (const prop of ['font', 'textBaseline', 'textAlign', 'fillStyle', 'strokeStyle', 'lineWidth']) {
    Object.defineProperty(ctx, prop, {
      get: () => state[prop],
      set: (v) => {
        state[prop] = v;
      },
    });
  }

  return ctx;
}

describe('WS1: patch-vela-drawing-text.mjs', () => {
  const firstPass = applyVelaTextPatch(VELA_CHUNK_SOURCE);
  const patched = firstPass.content;
  const rt = loadPatchedRuntime(patched);

  it('1. menerapkan patch secara idempoten dan lolos verifyVelaTextPatch', () => {
    assert.equal(patched.includes(PATCH_MARKER), true);
    const secondPass = applyVelaTextPatch(patched);
    assert.equal(secondPass.alreadyPatched, true);
    assert.equal(secondPass.content, patched);

    const check = verifyVelaTextPatch(patched);
    assert.equal(check.ok, true, `Transformasi hilang: ${check.missing.join(', ')}`);
    assert.deepEqual(check.missing, []);
  });

  it('2. CLI mendukung version guard (--strict vs non-strict) dan --verify pada file temp', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trawangan-vela-patch-'));
    try {
      const targetChunk = path.join(tmpDir, 'chunk-HMHA733L.js');
      const pkgPath = path.join(tmpDir, 'package.json');
      fs.writeFileSync(targetChunk, VELA_CHUNK_SOURCE, 'utf8');
      fs.writeFileSync(pkgPath, JSON.stringify({ name: '@luxalgo/vela', version: EXPECTED_VELA_VERSION }), 'utf8');

      // Patch + verify strict pada versi sesuai harus sukses
      const patchRes = spawnSync(process.execPath, [SCRIPT_PATH, '--target', targetChunk], {
        env: { ...process.env, VELA_PKG_PATH: pkgPath },
        encoding: 'utf8',
      });
      assert.equal(patchRes.status, 0, patchRes.stderr);

      const verifyRes = spawnSync(process.execPath, [SCRIPT_PATH, '--verify', '--strict', '--target', targetChunk], {
        env: { ...process.env, VELA_PKG_PATH: pkgPath },
        encoding: 'utf8',
      });
      assert.equal(verifyRes.status, 0, verifyRes.stderr);

      // Versi berbeda pada mode --strict wajib gagal non-zero
      fs.writeFileSync(pkgPath, JSON.stringify({ name: '@luxalgo/vela', version: '0.9.0' }), 'utf8');
      const strictMismatch = spawnSync(process.execPath, [SCRIPT_PATH, '--verify', '--strict', '--target', targetChunk], {
        env: { ...process.env, VELA_PKG_PATH: pkgPath },
        encoding: 'utf8',
      });
      assert.notEqual(strictMismatch.status, 0);
      assert.match(strictMismatch.stderr + strictMismatch.stdout, /0\.8\.3/);

      // Versi berbeda pada mode non-strict wajib memberi peringatan dan exit 0
      const warnMismatch = spawnSync(process.execPath, [SCRIPT_PATH, '--target', targetChunk], {
        env: { ...process.env, VELA_PKG_PATH: pkgPath },
        encoding: 'utf8',
      });
      assert.equal(warnMismatch.status, 0);
      assert.match(warnMismatch.stderr + warnMismatch.stdout, /0\.8\.3/);

      // --verify pada file yang belum dipatch harus gagal tanpa mengubah isi file
      fs.writeFileSync(pkgPath, JSON.stringify({ name: '@luxalgo/vela', version: EXPECTED_VELA_VERSION }), 'utf8');
      const unpatchedContent = VELA_CHUNK_SOURCE.replace(PATCH_MARKER, '');
      const cleanChunk = path.join(tmpDir, 'clean.js');
      // Hanya validasi bila sumber belum mengandung marker
      if (!unpatchedContent.includes('function resolveTextFontSize(')) {
        fs.writeFileSync(cleanChunk, unpatchedContent, 'utf8');
        const verifyFail = spawnSync(process.execPath, [SCRIPT_PATH, '--verify', '--strict', '--target', cleanChunk], {
          env: { ...process.env, VELA_PKG_PATH: pkgPath },
          encoding: 'utf8',
        });
        assert.notEqual(verifyFail.status, 0);
        assert.equal(fs.readFileSync(cleanChunk, 'utf8'), unpatchedContent);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('3. resolveTextFontSize membaca angka eksak, clamp 8..48, dan fallback enum/default', () => {
    assert.equal(rt.resolveTextFontSize({ fontSize: 11 }), 11);
    assert.equal(rt.resolveTextFontSize({ fontSize: 16 }), 16);
    assert.equal(rt.resolveTextFontSize({ fontSize: 24 }), 24);
    assert.equal(rt.resolveTextFontSize({ fontSize: 16.6 }), 17);
    assert.equal(rt.resolveTextFontSize({ fontSize: 4 }), 8);
    assert.equal(rt.resolveTextFontSize({ fontSize: 99 }), 48);
    assert.equal(rt.resolveTextFontSize({ fontSize: Number.NaN, size: 'large' }), 18);
    assert.equal(rt.resolveTextFontSize({ size: 'tiny' }), 10);
    assert.equal(rt.resolveTextFontSize({ size: 'huge' }), 28);
    assert.equal(rt.resolveTextFontSize({ size: 'invalid' }), 14);
    assert.equal(rt.resolveTextFontSize({}), 14);
    assert.equal(rt.resolveTextFontSize(null, 'small'), 12);
    assert.equal(rt.resolveTextFontSize({ fontSize: '20' as unknown as number, size: 'large' }), 18);
  });

  it('4. wrapTextLines membungkus kata, menjaga baris eksplisit, dan aman terhadap kata super panjang', () => {
    const ctx = createFakeCtx({ charWidth: 10 });
    assert.deepEqual(
      rt.wrapTextLines(ctx, 'Order block area penting', 120),
      ['Order block', 'area penting']
    );
    assert.deepEqual(
      rt.wrapTextLines(ctx, 'Baris1\n\nBaris3', 200),
      ['Baris1', '', 'Baris3']
    );
    assert.deepEqual(
      rt.wrapTextLines(ctx, 'SUPERCALIFRAGILISTIC ok', 80),
      ['SUPERCALIFRAGILISTIC', 'ok']
    );
    // maxWidth <= 24 tidak melakukan wrap
    assert.deepEqual(
      rt.wrapTextLines(ctx, 'satu dua tiga', 20),
      ['satu dua tiga']
    );
  });

  it('5. resolveTextBackgroundFill menerapkan backgroundOpacity tanpa double-multiply alpha', () => {
    assert.equal(rt.resolveTextBackgroundFill({}), null);
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: 'transparent' }), null);
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: 'rgba(0, 0, 0, 0)' }), null);
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: 'rgba(0, 0, 0, 0)', backgroundOpacity: 0.9 }), null);
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: '#ff0000' }), 'rgba(255, 0, 0, 0.75)');
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: '#ff0000', backgroundOpacity: 0.4 }), 'rgba(255, 0, 0, 0.4)');
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: '#ff0000', backgroundOpacity: 2 }), 'rgba(255, 0, 0, 1)');
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: '#ff0000', backgroundOpacity: 0 }), null);
    // Alpha yang sudah ada pada rgba(...) tidak dikalikan dua kali
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: 'rgba(10, 20, 30, 0.4)' }), 'rgba(10, 20, 30, 0.4)');
    assert.equal(rt.resolveTextBackgroundFill({ backgroundColor: 'rgba(10, 20, 30, 0.4)', backgroundOpacity: 0.5 }), 'rgba(10, 20, 30, 0.5)');
  });

  it('6. labelLayout untuk box mendukung seluruh kombinasi alignment 3x3 dengan padding dan clip', () => {
    const lh = rt.labelLineHeight(14);
    const makeBox = (hAlign: string, vAlign: string) => ({
      type: 'box',
      paneId: 'main',
      text: { value: 'OB 15m', fontSize: 14, hAlign, vAlign },
      handlePoints: () => [[100, 50], [300, 150]],
    });
    const hExpected: Record<string, number> = { left: 108, center: 200, right: 292 };
    const vExpected: Record<string, number> = {
      top: 56,
      center: 100 - lh / 2,
      bottom: 144 - lh,
    };

    for (const h of ['left', 'center', 'right']) {
      for (const v of ['top', 'center', 'bottom']) {
        const res = rt.labelLayout(makeBox(h, v), {});
        assert.equal(res.x, hExpected[h], `box x salah untuk ${h}/${v}`);
        assert.equal(res.top, vExpected[v], `box top salah untuk ${h}/${v}`);
        assert.equal(res.align, h);
        assert.equal(res.maxWidth, 184);
        assert.deepEqual(res.clip, { x: 100, y: 50, w: 200, h: 100 });
      }
    }
  });

  it('7. labelLayout untuk hline, hray, dan vline mendukung shape asli paneRect Vela ({ top, height } + proj.width/height)', () => {
    // Shape asli Vela di chunk-HMHA733L.js: paneRect hanya mengembalikan { top, height } tanpa x/y/width
    const proj = { width: 800, height: 440, paneRect: () => ({ top: 20, height: 400 }) };
    const lh = rt.labelLineHeight(14);

    // hline dengan pts[0][0] negatif tetap terlihat di dalam viewport pane
    const hlineLeft = rt.labelLayout({
      type: 'hline',
      paneId: 'main',
      text: { value: 'Support', fontSize: 14, hAlign: 'left', vAlign: 'top' },
      handlePoints: () => [[-500, 200]],
    }, proj);
    assert.equal(hlineLeft.x, 10);
    assert.equal(hlineLeft.align, 'left');
    assert.equal(hlineLeft.top, 200 - 4 - lh);

    const hlineCenter = rt.labelLayout({
      type: 'hline',
      paneId: 'main',
      text: { value: 'Support', fontSize: 14, hAlign: 'center', vAlign: 'center' },
      handlePoints: () => [[-500, 200]],
    }, proj);
    assert.equal(hlineCenter.x, 400);
    assert.equal(hlineCenter.top, 200 - lh / 2);

    const hlineRight = rt.labelLayout({
      type: 'hline',
      paneId: 'main',
      text: { value: 'Support', fontSize: 14, hAlign: 'right', vAlign: 'bottom' },
      handlePoints: () => [[-500, 200]],
    }, proj);
    assert.equal(hlineRight.x, 790);
    assert.equal(hlineRight.top, 204);

    // hray normal
    const hrayMid = rt.labelLayout({
      type: 'hray',
      paneId: 'main',
      text: { value: 'Ray', fontSize: 14, hAlign: 'center', vAlign: 'bottom' },
      handlePoints: () => [[200, 100]],
    }, proj);
    assert.equal(hrayMid.x, (208 + 790) / 2);
    assert.equal(hrayMid.top, 104);

    // hray di-pan jauh ke kiri (pts[0][0] negatif) tetap ter-clamp di dalam viewport
    const hrayPannedLeft = rt.labelLayout({
      type: 'hray',
      paneId: 'main',
      text: { value: 'Ray', fontSize: 14, hAlign: 'left', vAlign: 'top' },
      handlePoints: () => [[-500, 100]],
    }, proj);
    assert.equal(hrayPannedLeft.x, 10);
    assert.ok(Number.isFinite(hrayPannedLeft.x) && Number.isFinite(hrayPannedLeft.top));

    // hray di-pan ke kanan melewati lebar pane tidak membalik leftX > rightX
    const hrayPannedRight = rt.labelLayout({
      type: 'hray',
      paneId: 'main',
      text: { value: 'Ray', fontSize: 14, hAlign: 'right', vAlign: 'top' },
      handlePoints: () => [[950, 100]],
    }, proj);
    assert.equal(hrayPannedRight.x, 958);

    // vline
    const vline = rt.labelLayout({
      type: 'vline',
      paneId: 'main',
      text: { value: 'News', fontSize: 14, hAlign: 'left', vAlign: 'bottom' },
      handlePoints: () => [[300, 120]],
    }, proj);
    assert.equal(vline.x, 294);
    assert.equal(vline.align, 'right');
    assert.equal(vline.top, 20 + 400 - 10 - lh);
  });

  it('8. labelLayout untuk trendline menangani 3x3 dan urutan titik kanan-ke-kiri secara konsisten', () => {
    const lh = rt.labelLineHeight(14);
    const makeLine = (pts: number[][], hAlign: string, vAlign: string) => ({
      type: 'trendline',
      paneId: 'main',
      text: { value: 'TL', fontSize: 14, hAlign, vAlign },
      handlePoints: () => pts,
    });

    const swapped = rt.labelLayout(makeLine([[300, 100], [100, 100]], 'left', 'top'), {});
    const ordered = rt.labelLayout(makeLine([[100, 100], [300, 100]], 'left', 'top'), {});
    assert.equal(swapped.rotate.cx, 130);
    assert.equal(ordered.rotate.cx, 130);
    assert.equal(swapped.top, -6 - lh);

    const mid = rt.labelLayout(makeLine([[100, 100], [300, 100]], 'center', 'center'), {});
    assert.equal(mid.rotate.cx, 200);
    assert.equal(mid.top, -lh / 2);

    const rightBottom = rt.labelLayout(makeLine([[100, 100], [300, 100]], 'right', 'bottom'), {});
    assert.equal(rightBottom.rotate.cx, 270);
    assert.equal(rightBottom.top, 6);
  });

  it('9. paintLabel memakai fontSize eksak, wrap, clip, text background pill, dan paintTextFrame', () => {
    const ctx = createFakeCtx({ charWidth: 10 });
    const theme = { fontFamily: 'Inter', textColor: '#F7F7F7' };
    const box = {
      id: 'b1',
      type: 'box',
      paneId: 'main',
      text: {
        value: 'Zona demand sangat penting',
        fontSize: 16,
        hAlign: 'center',
        vAlign: 'bottom',
        backgroundColor: '#112233',
        backgroundOpacity: 0.8,
        borderColor: '#FF69B4',
        borderWidth: 1,
      },
      handlePoints: () => [[0, 0], [140, 120]],
    };

    rt.painterProto.paintLabel(ctx, box, {}, theme);
    assert.equal(ctx.ops.some((o) => o.op === 'clip'), true);
    assert.equal(ctx.ops.some((o) => o.op === 'roundRect'), true);
    const fillOps = ctx.ops.filter((o) => o.op === 'fillText');
    assert.ok(fillOps.length >= 2, 'Teks panjang pada box seharusnya di-wrap menjadi >= 2 baris');
    assert.equal(fillOps[0].state.font, '16px Inter');

    // Verifikasi pill background memakai rgba dengan opacity 0.8
    const pillFill = ctx.ops.find((o) => o.op === 'fill');
    assert.equal(pillFill?.state.fillStyle, 'rgba(17, 34, 51, 0.8)');

    // Verifikasi border pill digambar
    const pillStroke = ctx.ops.find((o) => o.op === 'stroke');
    assert.equal(pillStroke?.state.strokeStyle, '#FF69B4');
    assert.equal(pillStroke?.state.lineWidth, 1);

    // Fallback tanpa ctx.roundRect harus memakai ctx.rect tanpa crash
    const ctxNoRound = createFakeCtx({ charWidth: 8, hasRoundRect: false });
    rt.painterProto.paintLabel(ctxNoRound, {
      id: 't1',
      type: 'text',
      paneId: 'main',
      text: { value: 'Hello', fontSize: 14, backgroundColor: '#222222' },
      handlePoints: () => [[10, 20]],
    }, {}, theme);
    assert.equal(ctxNoRound.ops.some((o) => o.op === 'rect'), true);
    assert.equal(rt.painterProto.paintedFrames.length, 1);
  });

  it('10. paintLabel tidak menggambar pill maupun border saat backgroundColor transparent', () => {
    const ctx = createFakeCtx({ charWidth: 8 });
    const theme = { fontFamily: 'Inter', textColor: '#F7F7F7' };
    const hline = {
      id: 'h1',
      type: 'hline',
      paneId: 'main',
      text: {
        value: 'Level Kunci',
        fontSize: 14,
        backgroundColor: 'transparent',
        borderColor: '#FF69B4',
        borderWidth: 2,
      },
      handlePoints: () => [[100, 120]],
    };

    rt.painterProto.paintLabel(ctx, hline, {}, theme);
    assert.equal(ctx.ops.some((o) => o.op === 'fill'), false, 'Pill fill tidak boleh digambar saat OFF');
    assert.equal(ctx.ops.some((o) => o.op === 'stroke'), false, 'Pill border tidak boleh digambar saat pill OFF');
    assert.equal(ctx.ops.some((o) => o.op === 'roundRect'), false, 'roundRect pill tidak boleh dipanggil saat pill OFF');
    assert.equal(ctx.ops.some((o) => o.op === 'fillText'), true, 'Teks label tetap harus dirender');
  });

  it('11. upgrade in-place dari marker V1 ke V2 berjalan bersih dan idempoten', () => {
    const v2PillSnippet = `    if (bgFill) {
      const maxLineW = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
      if (maxLineW > 0) {
        const pPadX = 6;
        const pPadY = 3;
        const pillW = maxLineW + pPadX * 2;
        const pillH = lines.length * lh + pPadY * 2;
        const pillX = layout.align === "center"
          ? layout.x - maxLineW / 2 - pPadX
          : layout.align === "right"
            ? layout.x - maxLineW - pPadX
            : layout.x - pPadX;
        const pillY = top - pPadY;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(pillX, pillY, pillW, pillH, 4);
        } else {
          ctx.rect(pillX, pillY, pillW, pillH);
        }
        ctx.fillStyle = bgFill;
        ctx.fill();
        if (borderColor && borderWidth > 0) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.lineWidth = borderWidth;
          ctx.strokeStyle = borderColor;
          ctx.stroke();
          ctx.restore();
        }
      }
    }`;
    const v1PillSnippet = `    if (bgFill || (borderColor && borderWidth > 0)) {
      const maxLineW = Math.max(0, ...lines.map((l) => ctx.measureText(l).width));
      if (maxLineW > 0) {
        const pPadX = 6;
        const pPadY = 3;
        const pillW = maxLineW + pPadX * 2;
        const pillH = lines.length * lh + pPadY * 2;
        const pillX = layout.align === "center"
          ? layout.x - maxLineW / 2 - pPadX
          : layout.align === "right"
            ? layout.x - maxLineW - pPadX
            : layout.x - pPadX;
        const pillY = top - pPadY;
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(pillX, pillY, pillW, pillH, 4);
        } else {
          ctx.rect(pillX, pillY, pillW, pillH);
        }
        if (bgFill) {
          ctx.fillStyle = bgFill;
          ctx.fill();
        }
        if (borderColor && borderWidth > 0) {
          ctx.save();
          ctx.setLineDash([]);
          ctx.lineWidth = borderWidth;
          ctx.strokeStyle = borderColor;
          ctx.stroke();
          ctx.restore();
        }
      }
    }`;
    const syntheticV1 = patched
      .replace(PATCH_MARKER, LEGACY_PATCH_MARKER_V1)
      .replace(v2PillSnippet, v1PillSnippet)
      .replace(
        '  const rect = proj?.paneRect?.(d.paneId) ?? null;\n  // Vela native paneRect mengembalikan { top, height } tanpa x/y/width; fallback mendukung keduanya\n  const paneX = Number.isFinite(rect?.x) ? rect.x : 0;\n  const paneW = Number.isFinite(rect?.width) ? rect.width : (Number.isFinite(proj?.width) ? proj.width : null);\n  const paneY = Number.isFinite(rect?.top) ? rect.top : (Number.isFinite(rect?.y) ? rect.y : 0);\n  const paneH = Number.isFinite(rect?.height) ? rect.height : (Number.isFinite(proj?.height) ? proj.height : null);',
        '  const rect = proj?.paneRect?.(d.paneId) ?? null;'
      )
      .replace(
        '      const x = paneW !== null\n        ? hAlign === "left" ? paneX + 10 : hAlign === "right" ? paneX + paneW - 10 : paneX + paneW / 2\n        : pts[0][0] + 8;',
        '      const x = rect\n        ? hAlign === "left" ? rect.x + 10 : hAlign === "right" ? rect.x + rect.width - 10 : rect.x + rect.width / 2\n        : pts[0][0] + 8;'
      )
      .replace(
        '      const leftX = paneW !== null ? Math.max(paneX + 10, pts[0][0] + 8) : pts[0][0] + 8;\n      const rightX = paneW !== null ? Math.max(leftX, paneX + paneW - 10) : leftX;',
        '      const leftX = pts[0][0] + 8;\n      const rightX = rect ? rect.x + rect.width - 10 : leftX;'
      )
      .replace(
        '      const top = paneH !== null\n        ? vAlign === "top" ? paneY + 10 : vAlign === "bottom" ? paneY + paneH - 10 - totalH : paneY + paneH / 2 - totalH / 2\n        : pts[0][1] + 10;',
        '      const top = rect\n        ? vAlign === "top" ? rect.y + 10 : vAlign === "bottom" ? rect.y + rect.height - 10 - totalH : rect.y + rect.height / 2 - totalH / 2\n        : pts[0][1] + 10;'
      )
      .replace('    case "hline":\n    case "crossline": {', '    case "hline": {')
      .replace(
        '    case "rotatedrect":\n    case "ellipse":\n    case "triangle":\n    case "parallelchannel":\n    case "disjointchannel":\n    case "flattopbottom":\n    case "regressionchannel":\n    case "fibretracement":\n    case "fibextension":\n    case "fibextensiontrend":\n    case "fibchannel":\n    case "fibfan":\n    case "gannbox":\n    case "gannsquare":\n    case "datepricerange": {',
        '    case "rotatedrect":\n    case "ellipse":\n    case "triangle":\n    case "parallelchannel": {'
      )
      .replace(
        '    if (d instanceof MeasureBox) {\n      this.paintMeasureBox(ctx, d, proj, theme);\n      this.paintLabel(ctx, d, proj, theme);\n      return;\n    }',
        '    if (d instanceof MeasureBox) {\n      this.paintMeasureBox(ctx, d, proj, theme);\n      return;\n    }'
      )
      .replace(
        'function labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx, defaultVAlign = "center") {\n  const padX = 8;\n  const padY = 6;\n  const boxW = Math.max(0, maxX - minX);\n  const boxH = Math.max(0, maxY - minY);\n  const maxWidth = Math.max(0, boxW - padX * 2);\n  const hAlign = normalizeLabelHAlign(text.hAlign, "center");\n  const vAlign = normalizeLabelVAlign(text.vAlign, defaultVAlign);',
        'function labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx) {\n  const padX = 8;\n  const padY = 6;\n  const boxW = Math.max(0, maxX - minX);\n  const boxH = Math.max(0, maxY - minY);\n  const maxWidth = Math.max(0, boxW - padX * 2);\n  const hAlign = normalizeLabelHAlign(text.hAlign, "center");\n  const vAlign = normalizeLabelVAlign(text.vAlign, "center");'
      )
      .replace(
        '      return labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx, d.type === "datepricerange" ? "top" : "center");',
        '      return labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx);'
      )
      .replaceAll('const fs = resolveTextFontSize(d.text, "normal");', 'const fs = namedFontSize(d.text?.size ?? "normal");');
    assert.equal(verifyVelaTextPatch(syntheticV1).ok, false);
    const upgraded = applyVelaTextPatch(syntheticV1);
    assert.equal(upgraded.alreadyPatched, false);
    assert.equal(upgraded.content.includes(PATCH_MARKER), true);
    assert.equal(upgraded.content.includes(LEGACY_PATCH_MARKER_V1), false);
    assert.equal(verifyVelaTextPatch(upgraded.content).ok, true);
    assert.equal(upgraded.content, patched);
  });

  it('13. crossline, channel/fib/gann, dan datepricerange didukung penuh di labelLayout & MeasureBox', () => {
    const proj = { width: 800, height: 400, paneRect: () => ({ top: 0, height: 400 }) };

    const cross = rt.labelLayout(
      {
        type: 'crossline',
        paneId: 'price',
        text: { value: 'Pivot', size: 'normal', hAlign: 'right', vAlign: 'bottom' },
        handlePoints: () => [[120, 200]],
      },
      proj
    );
    assert.equal(cross.x, 790);
    assert.equal(cross.align, 'right');
    assert.equal(cross.top, 204);

    for (const type of ['disjointchannel', 'flattopbottom', 'regressionchannel', 'fibretracement', 'gannbox', 'datepricerange']) {
      const lay = rt.labelLayout(
        {
          type,
          paneId: 'price',
          text: { value: 'Label', size: 'normal', hAlign: 'center', vAlign: 'top' },
          handlePoints: () => [[100, 100], [300, 200]],
        },
        proj
      );
      assert.equal(lay.x, 200, `${type} x`);
      assert.equal(lay.top, 106, `${type} top`);
      assert.equal(lay.align, 'center', `${type} align`);
      assert.ok(lay.clip, `${type} harus memiliki clip`);
    }

    const patchedChunk = applyVelaTextPatch(VELA_CHUNK_SOURCE).content;
    assert.equal(
      patchedChunk.includes('this.paintMeasureBox(ctx, d, proj, theme);\n      this.paintLabel(ctx, d, proj, theme);'),
      true,
      'MeasureBox (datepricerange) wajib memanggil paintLabel'
    );
    assert.equal(
      patchedChunk.includes('const fs = namedFontSize(d.text?.size ?? "normal");'),
      false,
      'paintMeasureBox dan paintPosition tidak boleh lagi memakai namedFontSize untuk d.text'
    );

    // datepricerange default ke vAlign "top" agar tidak menimpa angka pengukuran di tengah kotak
    const measureDefault = rt.labelLayout(
      {
        type: 'datepricerange',
        paneId: 'price',
        text: { value: 'Swing', size: 'normal', hAlign: 'center' },
        handlePoints: () => [[100, 100], [300, 260]],
      },
      proj
    );
    assert.equal(measureDefault.top, 106);
  });

  it('12. dblClick memancarkan trawangan:edit-drawing-text dan melewati editTextInline bila preventDefault', () => {
    const dispatched: Array<{ type: string; detail: unknown; bubbles: boolean; cancelable: boolean }> = [];
    const hitDrawing = { id: 'draw-1', type: 'text', _hit: true };

    // Kasus 1: host memanggil preventDefault -> skip editTextInline
    const ctrlPrevented = rt.makeController({
      drawings: [hitDrawing],
      proj: {},
      overlayHost: {
        dispatchEvent(ev: CustomEvent) {
          dispatched.push({
            type: ev.type,
            detail: ev.detail,
            bubbles: ev.bubbles,
            cancelable: ev.cancelable,
          });
          ev.preventDefault();
          return false;
        },
      },
    });
    assert.equal(ctrlPrevented.dblClick(10, 10), true);
    assert.equal(ctrlPrevented.editCalls.length, 0);
    assert.deepEqual(dispatched[0], {
      type: 'trawangan:edit-drawing-text',
      detail: { id: 'draw-1', type: 'text' },
      bubbles: true,
      cancelable: true,
    });

    // Kasus 2: host tidak memanggil preventDefault -> lanjut ke editTextInline bawaan
    const ctrlAllowed = rt.makeController({
      drawings: [hitDrawing],
      proj: {},
      overlayHost: {
        dispatchEvent() {
          return true;
        },
      },
    });
    assert.equal(ctrlAllowed.dblClick(10, 10), true);
    assert.deepEqual(ctrlAllowed.editCalls, ['draw-1']);
  });
});
