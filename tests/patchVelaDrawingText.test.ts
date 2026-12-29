import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

import {
  LEGACY_PATCH_MARKER_V1,
  LEGACY_PATCH_MARKER_V5,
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
  const paintFibRatiosBlock = extractBlock(
    patchedSource,
    'paintFibRatios(ctx, d, proj, theme) {',
    '/** Paint a concentric-ring fib tool'
  );
  const paintRadialFibBlock = extractBlock(
    patchedSource,
    'paintRadialFib(ctx, d, proj, theme) {',
    '/** Paint a Gann square\'s concentric'
  );
  const paintMachFigureBlock = extractBlock(
    patchedSource,
    'paintMachFigure(ctx, d, proj, theme) {',
    '/** Paint a Dedekind tessellation'
  );
  const paintMeasureBoxBlock = extractBlock(
    patchedSource,
    'paintMeasureBox(ctx, d, proj, theme) {',
    '/** Paint a position tool'
  );
  const paintPositionBlock = extractBlock(
    patchedSource,
    'paintPosition(ctx, d, proj, theme) {',
    '/** Paint a linear-regression channel'
  );
  const paintRegressionChannelBlock = extractBlock(
    patchedSource,
    'paintRegressionChannel(ctx, d, proj, theme) {',
    '/** Placement preview for the magnifier'
  );
  const paintMagnifierBlock = extractBlock(
    patchedSource,
    'paintMagnifier(ctx, d, proj, theme) {',
    '/** The magnifier\'s candle/bar loop'
  );
  const paintMagnifierNoticeBlock = extractBlock(
    patchedSource,
    'paintMagnifierNotice(ctx, text, x0, y0, w, h, theme) {',
    '/** A bottom-center pill prompting'
  );
  const paintPlacementHintBlock = extractBlock(
    patchedSource,
    'paintPlacementHint(ctx, text, theme, width, height) {',
    '/** Paint a fixed-range volume profile'
  );
  const paintPriceNoteBlock = extractBlock(
    patchedSource,
    'paintPriceNote(ctx, d, proj, theme) {',
    '/** A Signpost:'
  );
  const paintPriceLabelBlock = extractBlock(
    patchedSource,
    'paintPriceLabel(ctx, d, proj, theme) {',
    '/** Paint a pattern:'
  );
  const paintPatternBlock = extractBlock(
    patchedSource,
    'paintPattern(ctx, d, proj, theme) {',
    '/** Paint a highlighter:'
  );
  const paintInfoLineBlock = extractBlock(
    patchedSource,
    'paintInfoLine(ctx, d, proj, theme) {',
    '/** Paint a trend angle:'
  );
  const paintTrendAngleBlock = extractBlock(
    patchedSource,
    'paintTrendAngle(ctx, d, proj, theme) {',
    '/** Paint a fixed-size arrow marker'
  );
  const quickMeasurePaintLabelBlock = extractBlock(
    patchedSource,
    'paintLabel(ctx, proj, theme, midX, boxTop, boxBot, color, lines) {',
    '};\n\n// src/renderers/native/drawings/DrawingKeys.ts'
  );
  const dblClickBlock = extractBlock(
    patchedSource,
    'dblClick(x, y) {',
    '/** Keyboard pre-empt:'
  );

  const factory = new Function(`
    ${helpersTop}
    ${layoutBlock}
    const BULLISH = '#26a69a';
    const BEARISH = '#ef5350';
    const BADGE_FILL = '#1e222d';
    const BADGE_STROKE = '#363a45';
    const VALID_FILL = '#26a69a';
    const INVALID_FILL = '#ef5350';
    const dashPattern = () => [];
    const roundRect = (ctx, x, y, w, h, r) => {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
      else ctx.rect(x, y, w, h);
    };
    const withAlpha = (c, a) => c + '@' + a;
    const formatPriceTag = (p) => String(p);
    const formatMachRatio = (r) => 'M' + r;
    const effectiveFillColor = (d, theme) => d.style?.fillColor ?? null;
    const magnifierTimeframeLabel = (tf) => String(tf || '1m');
    const lineSegmentIntersection = () => null;
    const painterProto = {
      targets: {},
      paintedFrames: [],
      seriesLook: { style: 'candles', upColor: '#0f0', downColor: '#f00', lineColor: '#00f' },
      stroke(ctx, style, draw) {
        ctx.save();
        ctx.beginPath();
        draw();
        ctx.stroke();
        ctx.restore();
      },
      applyStroke(ctx, style) {
        ctx.strokeStyle = style?.lineColor ?? '#fff';
        ctx.lineWidth = style?.lineWidth ?? 1;
      },
      paintTextFrame(...args) { this.paintedFrames.push(args); },
      paintMagnifierBars() {},
      paintMagnifierLine() {},
      ${paintLabelBlock},
      ${paintFibRatiosBlock},
      ${paintRadialFibBlock},
      ${paintMachFigureBlock},
      ${paintMeasureBoxBlock},
      ${paintPositionBlock},
      ${paintRegressionChannelBlock},
      ${paintMagnifierBlock},
      ${paintMagnifierNoticeBlock},
      ${paintPlacementHintBlock},
      ${paintPriceNoteBlock},
      ${paintPriceLabelBlock},
      ${paintPatternBlock},
      ${paintInfoLineBlock},
      ${paintTrendAngleBlock},
    };
    const quickMeasureProto = {
      ${quickMeasurePaintLabelBlock}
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
      resolveThemeBaseFontSize,
      resolveCanvasMetricFontSize,
      resolveProportionalNamedFontSize,
      resolveTextFontSize,
      resolveLabelFontSize,
      wrapTextLines,
      resolveTextBackgroundFill,
      labelLineHeight,
      labelLayout,
      painterProto,
      quickMeasureProto,
      makeController,
    };
  `);

  return factory();
}

/**
 * Merekonstruksi fixture V5 dari sumber chunk Vela yang sudah ber-marker V5 maupun V6.
 * Memungkinkan pengujian upgrade V5->V6, V1->V6, dan raw->V6 berjalan penuh tanpa tergantung status `node_modules`.
 */
function reconstructV5Source(source: string): string {
  if (source.includes(LEGACY_PATCH_MARKER_V5)) {
    return source;
  }
  assert.equal(
    source.includes(PATCH_MARKER),
    true,
    'Sumber chunk Vela harus ber-marker V5 atau V6 untuk rekonstruksi fixture.'
  );

  const helpersV6 = `function resolveThemeBaseFontSize(theme) {
  const raw = theme?.fontSize;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(9, Math.min(32, Math.round(raw)));
  }
  return 12;
}
function resolveCanvasMetricFontSize(theme, delta = 0) {
  return Math.max(9, Math.min(32, Math.round(resolveThemeBaseFontSize(theme) + delta)));
}
function resolveProportionalNamedFontSize(size, theme, fallbackSize = "small") {
  const basePx = namedFontSize(size) || namedFontSize(fallbackSize) || 12;
  return Math.max(9, Math.min(32, Math.round(basePx * (resolveThemeBaseFontSize(theme) / 12))));
}
function resolveTextFontSize(text, fallbackSize = "normal", theme = null) {
  const raw = text?.fontSize;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(8, Math.min(48, Math.round(raw)));
  }
  if (fallbackSize === "metric") {
    return resolveThemeBaseFontSize(theme);
  }
  return namedFontSize(text?.size ?? fallbackSize) || resolveThemeBaseFontSize(theme);
}
function resolveLabelFontSize(d, text, theme = null) {
  const type = typeof d?.type === "string" ? d.type.toLowerCase() : "";
  const isMetric =
    type === "datepricerange" ||
    type === "position" ||
    type === "longposition" ||
    type === "shortposition" ||
    type === "pricenote" ||
    type === "pricelabel";
  return resolveTextFontSize(text, isMetric ? "metric" : "normal", theme);
}`;
  const helpersV5 = `function resolveTextFontSize(text, fallbackSize = "normal") {
  const raw = text?.fontSize;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(8, Math.min(48, Math.round(raw)));
  }
  return namedFontSize(text?.size ?? fallbackSize) || 14;
}`;

  const replaceOnce = (src: string, from: string, to: string, label: string): string => {
    const idx = src.indexOf(from);
    assert.notEqual(idx, -1, `Snippet V6 untuk rekonstruksi V5 tidak ditemukan: ${label}`);
    assert.equal(src.indexOf(from, idx + 1), -1, `Snippet V6 tidak unik: ${label}`);
    return src.replace(from, to);
  };

  let out = replaceOnce(source, PATCH_MARKER, LEGACY_PATCH_MARKER_V5, 'marker');
  out = replaceOnce(out, helpersV6, helpersV5, 'helpers');

  out = replaceOnce(
    out,
    `  paintLabel(ctx, d, proj, theme) {
    const text = d.text;
    if (!text || !text.value || d.id === this.targets.mutedLabel) return;
    const fs = resolveLabelFontSize(d, text, theme);
    const lh = labelLineHeight(fs);
    ctx.save();
    ctx.font = \`\${text.bold ? "bold " : ""}\${text.italic ? "italic " : ""}\${fs}px \${theme.fontFamily}\`;
    const layout = labelLayout(d, proj, ctx, theme);`,
    `  paintLabel(ctx, d, proj, theme) {
    const text = d.text;
    if (!text || !text.value || d.id === this.targets.mutedLabel) return;
    const fs = resolveTextFontSize(text);
    const lh = labelLineHeight(fs);
    ctx.save();
    ctx.font = \`\${text.bold ? "bold " : ""}\${text.italic ? "italic " : ""}\${fs}px \${theme.fontFamily}\`;
    const layout = labelLayout(d, proj, ctx);`,
    'paintLabel'
  );

  out = replaceOnce(
    out,
    `function labelLayout(d, proj, ctx, theme = null) {
  const text = d.text;
  if (!text) return null;
  const pts = d.handlePoints(proj);
  const rawLines = String(text.value ?? "").split("\\n");
  const linesCount = Math.max(1, rawLines.length);
  const lh = labelLineHeight(resolveLabelFontSize(d, text, theme));`,
    `function labelLayout(d, proj, ctx) {
  const text = d.text;
  if (!text) return null;
  const pts = d.handlePoints(proj);
  const rawLines = String(text.value ?? "").split("\\n");
  const linesCount = Math.max(1, rawLines.length);
  const lh = labelLineHeight(resolveTextFontSize(text));`,
    'labelLayout'
  );

  out = replaceOnce(
    out,
    `    const fs = resolveTextFontSize(d.text, "metric", theme);
    const subFs = Math.max(9, fs - 1);
    ctx.fillStyle = d.text?.color ?? theme.textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;
    const cx = x1 + w / 2;
    const headerGap = Math.max(7, Math.round(fs * 0.75));
    const topY = Math.min(ey, sy, ty) - headerGap;
    if (d.showHeader) ctx.fillText(d.headerLabel(), cx, d.showLossSize ? topY - Math.round(fs * 1.15) : topY);
    ctx.font = \`\${subFs}px \${theme.fontFamily}\`;
    if (d.showLossSize) ctx.fillText(d.lossSizeLabel(), cx, topY);
    const profitH = Math.abs(ty - ey);
    const lossH = Math.abs(sy - ey);
    const minZoneH = Math.round(subFs * 1.35) + 4;
    const minZoneW = 48;
    if (d.showTargetLabel && profitH >= minZoneH && w >= minZoneW) ctx.fillText(d.targetLabel(), cx, (ey + ty) / 2);
    if (d.showStopLabel && lossH >= minZoneH && w >= minZoneW) ctx.fillText(d.stopLabel(), cx, (ey + sy) / 2);`,
    `    const fs = resolveTextFontSize(d.text, "normal");
    ctx.fillStyle = d.text?.color ?? theme.textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;
    const cx = x1 + w / 2;
    const topY = Math.min(ey, sy, ty) - 9;
    if (d.showHeader) ctx.fillText(d.headerLabel(), cx, d.showLossSize ? topY - Math.round(fs * 1.15) : topY);
    ctx.font = \`\${Math.max(10, fs - 1)}px \${theme.fontFamily}\`;
    if (d.showLossSize) ctx.fillText(d.lossSizeLabel(), cx, topY);
    if (d.showTargetLabel) ctx.fillText(d.targetLabel(), cx, (ey + ty) / 2);
    if (d.showStopLabel) ctx.fillText(d.stopLabel(), cx, (ey + sy) / 2);`,
    'paintPosition'
  );

  // Sisa `resolveTextFontSize(d.text, "metric", theme)` berada tepat di paintMeasureBox
  out = replaceOnce(
    out,
    'const fs = resolveTextFontSize(d.text, "metric", theme);',
    'const fs = resolveTextFontSize(d.text, "normal");',
    'paintMeasureBox'
  );

  const priceTagV6 = `    const priceStr = formatPriceTag(a.price);
    const text = d.text;
    const fs = resolveTextFontSize(text, "metric", theme);`;
  const priceTagV5 = `    const priceStr = formatPriceTag(a.price);
    const text = d.text;
    const fs = resolveTextFontSize(text, "normal");`;
  assert.equal(out.split(priceTagV6).length - 1, 2, 'Harus ada 2 callsite priceTag V6');
  out = out.replaceAll(priceTagV6, priceTagV5);

  out = replaceOnce(
    out,
    'const numFont = `${resolveProportionalNamedFontSize(d.numbersSize, theme, "small")}px ${theme.fontFamily}`;',
    'const numFont = `${namedFontSize(d.numbersSize)}px ${theme.fontFamily}`;',
    'paintFibRatios-num'
  );
  out = replaceOnce(
    out,
    'const lblFont = `${resolveProportionalNamedFontSize(d.labelsSize, theme, "small")}px ${theme.fontFamily}`;',
    'const lblFont = `${namedFontSize(d.labelsSize)}px ${theme.fontFamily}`;',
    'paintFibRatios-lbl'
  );
  out = replaceOnce(
    out,
    'const font = `${resolveProportionalNamedFontSize(d.numbersSize, theme, "small")}px ${theme.fontFamily}`;',
    'const font = `${namedFontSize(d.numbersSize)}px ${theme.fontFamily}`;',
    'paintRadialFib'
  );
  out = replaceOnce(
    out,
    'const font = `${resolveProportionalNamedFontSize("small", theme, "small")}px ${theme.fontFamily}`;',
    'const font = `${namedFontSize("small")}px ${theme.fontFamily}`;',
    'paintMachFigure'
  );
  out = replaceOnce(
    out,
    `    if (L.showR2) {
      const txt = \`R\\xB2 \${Math.round(L.r2 * 100)}%\`;
      const fs = resolveCanvasMetricFontSize(theme, -1);
      ctx.font = \`\${fs}px \${theme.fontFamily}\`;
      const tw = ctx.measureText(txt).width;
      const pad = Math.max(5, Math.round(fs * 0.45));
      const badgeH = Math.max(16, Math.round(fs * 1.45));
      const gap = 4;
      const boxW = tw + pad * 2;
      const bx = L.x0 - gap - boxW;
      const by = L.midY0 - badgeH / 2;
      ctx.save();
      ctx.globalAlpha = 0.9 * ctx.globalAlpha;
      roundRect(ctx, bx, by - badgeH / 2, boxW, badgeH, 3);
      ctx.fillStyle = BADGE_FILL;
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = theme.textColor;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, bx + pad, by);
      ctx.textBaseline = "alphabetic";
    }`,
    `    if (L.showR2) {
      const txt = \`R\\xB2 \${Math.round(L.r2 * 100)}%\`;
      ctx.font = \`11px \${theme.fontFamily}\`;
      const tw = ctx.measureText(txt).width;
      const pad = 5;
      const gap = 4;
      const boxW = tw + pad * 2;
      const bx = L.x0 - gap - boxW;
      const by = L.midY0 - 9;
      ctx.save();
      ctx.globalAlpha = 0.9 * ctx.globalAlpha;
      roundRect(ctx, bx, by - 8, boxW, 16, 3);
      ctx.fillStyle = BADGE_FILL;
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = theme.textColor;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(txt, bx + pad, by);
      ctx.textBaseline = "alphabetic";
    }`,
    'paintRegressionChannel'
  );
  out = replaceOnce(
    out,
    `      const fs = resolveCanvasMetricFontSize(theme, -2);
      const chipH = Math.max(17, Math.round(fs * 1.6));
      const gap = 4;
      const pane = proj.paneRect?.(d.paneId);
      const paneBottom = pane ? pane.top + pane.height : proj.height;
      const below = y1 + gap + chipH <= paneBottom;
      const chipY = below ? y1 + gap : y1 - gap - chipH;
      ctx.save();
      ctx.font = \`\${fs}px \${theme.fontFamily}\`;`,
    `      const chipH = 17;
      const gap = 4;
      const pane = proj.paneRect?.(d.paneId);
      const paneBottom = pane ? pane.top + pane.height : proj.height;
      const below = y1 + gap + chipH <= paneBottom;
      const chipY = below ? y1 + gap : y1 - gap - chipH;
      ctx.save();
      ctx.font = \`10px \${theme.fontFamily}\`;`,
    'paintMagnifier-chip'
  );
  out = replaceOnce(
    out,
    `    const fs = resolveCanvasMetricFontSize(theme, -1);
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;
    ctx.fillStyle = withAlpha(theme.textColor, 0.55);`,
    `    ctx.font = \`11px \${theme.fontFamily}\`;
    ctx.fillStyle = withAlpha(theme.textColor, 0.55);`,
    'paintMagnifierNotice'
  );
  out = replaceOnce(
    out,
    `    const fs = resolveCanvasMetricFontSize(theme, -1);
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;
    const tw = ctx.measureText(text).width;
    const pillW = tw + 24;
    const pillH = Math.max(22, Math.round(fs * 2.1));`,
    `    ctx.font = \`11px \${theme.fontFamily}\`;
    const tw = ctx.measureText(text).width;
    const pillW = tw + 24;
    const pillH = 24;`,
    'paintPlacementHint'
  );
  out = replaceOnce(
    out,
    `    ctx.fillStyle = theme.textColor;
    ctx.font = \`bold \${resolveCanvasMetricFontSize(theme, 0)}px \${theme.fontFamily}\`;`,
    `    ctx.fillStyle = theme.textColor;
    ctx.font = \`bold 12px \${theme.fontFamily}\`;`,
    'paintPattern-vertex'
  );
  out = replaceOnce(
    out,
    `    if (d.legRatios()) {
      ctx.font = \`\${resolveCanvasMetricFontSize(theme, -1)}px \${theme.fontFamily}\`;`,
    `    if (d.legRatios()) {
      ctx.font = \`11px \${theme.fontFamily}\`;`,
    'paintPattern-ratio'
  );
  out = replaceOnce(
    out,
    `      const nameFs = resolveCanvasMetricFontSize(theme, 0);
      const nameOffset = Math.max(22, Math.round(nameFs * 1.85));
      ctx.font = \`bold \${nameFs}px \${theme.fontFamily}\`;
      ctx.fillStyle = valid === false ? INVALID_FILL : VALID_FILL;
      ctx.textAlign = "center";
      ctx.textBaseline = above ? "bottom" : "top";
      ctx.fillText(\`\${name} \${valid ? "\\u2713" : "\\u2717"}\`, dPt[0], above ? dPt[1] - nameOffset : dPt[1] + nameOffset);`,
    `      ctx.font = \`bold 12px \${theme.fontFamily}\`;
      ctx.fillStyle = valid === false ? INVALID_FILL : VALID_FILL;
      ctx.textAlign = "center";
      ctx.textBaseline = above ? "bottom" : "top";
      ctx.fillText(\`\${name} \${valid ? "\\u2713" : "\\u2717"}\`, dPt[0], above ? dPt[1] - 22 : dPt[1] + 22);`,
    'paintPattern-name'
  );
  out = replaceOnce(
    out,
    '        this.paintInfoLine(ctx, d, proj, theme);',
    '        this.paintInfoLine(ctx, d, proj);',
    'paintInfoLine-call'
  );
  out = replaceOnce(
    out,
    '  paintInfoLine(ctx, d, proj, theme) {',
    '  paintInfoLine(ctx, d, proj) {',
    'paintInfoLine-sig'
  );
  out = replaceOnce(
    out,
    `    const fs = resolveCanvasMetricFontSize(theme, -1);
    const monoFamily = theme?.monoFontFamily || "monospace";
    ctx.font = \`\${fs}px \${monoFamily}\`;
    const bw = ctx.measureText(txt).width + 12;
    const bh = Math.max(18, Math.round(fs * 1.6));`,
    `    ctx.font = "11px monospace";
    const bw = ctx.measureText(txt).width + 12;
    const bh = 18;`,
    'paintInfoLine-font'
  );
  out = replaceOnce(
    out,
    `    const fs = resolveCanvasMetricFontSize(theme, -1);
    ctx.fillStyle = color;
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;`,
    `    ctx.fillStyle = color;
    ctx.font = \`11px \${theme.fontFamily}\`;`,
    'paintTrendAngle'
  );
  out = replaceOnce(
    out,
    `    const fs = resolveCanvasMetricFontSize(theme, 0);
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
    const lh = Math.round(fs * 1.35);
    const h = lines.length * lh + 8;
    let y = boxBot + 8;
    if (y + h > proj.height) y = boxTop - h - 8;
    const x = midX - w / 2;
    ctx.fillStyle = theme.background;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const r = 4;
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = theme.textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => ctx.fillText(line, midX, y + 4 + lh / 2 + i * lh));`,
    `    ctx.font = \`12px \${theme.fontFamily}\`;
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
    const lh = 16;
    const h = lines.length * lh + 8;
    let y = boxBot + 8;
    if (y + h > proj.height) y = boxTop - h - 8;
    const x = midX - w / 2;
    ctx.fillStyle = theme.background;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const r = 4;
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = theme.textColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => ctx.fillText(line, midX, y + 8 + lh / 2 + i * lh));`,
    'quickMeasure'
  );

  assert.equal(out.includes(LEGACY_PATCH_MARKER_V5), true);
  assert.equal(out.includes(PATCH_MARKER), false);
  return out;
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
    fillRect(...args: unknown[]) {
      ops.push({ op: 'fillRect', args, state: { ...state } });
    },
    strokeRect(...args: unknown[]) {
      ops.push({ op: 'strokeRect', args, state: { ...state } });
    },
    moveTo(...args: unknown[]) {
      ops.push({ op: 'moveTo', args, state: { ...state } });
    },
    lineTo(...args: unknown[]) {
      ops.push({ op: 'lineTo', args, state: { ...state } });
    },
    arc(...args: unknown[]) {
      ops.push({ op: 'arc', args, state: { ...state } });
    },
    closePath() {
      ops.push({ op: 'closePath', args: [], state: { ...state } });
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
    assert.equal(rt.resolveTextFontSize({ size: 'invalid' }), 12);
    assert.equal(rt.resolveTextFontSize({ size: 'invalid' }, 'normal', { fontSize: 15 }), 15);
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

  it('11. upgrade in-place dari marker V5 ke V6 berjalan bersih dan idempoten', () => {
    assert.equal(PATCH_MARKER, '/* TRAWANGAN_VELA_TEXT_PATCH_V6 */');
    assert.equal(LEGACY_PATCH_MARKER_V5, '/* TRAWANGAN_VELA_TEXT_PATCH_V5 */');
    // Fixture V5 selalu tersedia baik saat node_modules masih V5 maupun sudah V6
    const v5Source = reconstructV5Source(VELA_CHUNK_SOURCE);
    assert.equal(verifyVelaTextPatch(v5Source).ok, false);
    const upgraded = applyVelaTextPatch(v5Source);
    assert.equal(upgraded.alreadyPatched, false);
    assert.equal(upgraded.content.includes(PATCH_MARKER), true);
    assert.equal(upgraded.content.includes(LEGACY_PATCH_MARKER_V5), false);
    assert.equal(verifyVelaTextPatch(upgraded.content).ok, true);
    assert.equal(upgraded.content, patched);

    // Uji idempotensi V6 -> V6
    const secondUpgrade = applyVelaTextPatch(upgraded.content);
    assert.equal(secondUpgrade.alreadyPatched, true);
    assert.equal(secondUpgrade.content, patched);

    // Uji CLI menolak file V5 pada --verify --strict lalu sukses setelah upgrade
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trawangan-vela-v5-'));
    try {
      const targetChunk = path.join(tmpDir, 'chunk-HMHA733L.js');
      const pkgPath = path.join(tmpDir, 'package.json');
      fs.writeFileSync(targetChunk, v5Source, 'utf8');
      fs.writeFileSync(pkgPath, JSON.stringify({ name: '@luxalgo/vela', version: EXPECTED_VELA_VERSION }), 'utf8');

      const failV5 = spawnSync(process.execPath, [SCRIPT_PATH, '--verify', '--strict', '--target', targetChunk], {
        env: { ...process.env, VELA_PKG_PATH: pkgPath },
        encoding: 'utf8',
      });
      assert.notEqual(failV5.status, 0);

      const upgradeRes = spawnSync(process.execPath, [SCRIPT_PATH, '--target', targetChunk], {
        env: { ...process.env, VELA_PKG_PATH: pkgPath },
        encoding: 'utf8',
      });
      assert.equal(upgradeRes.status, 0, upgradeRes.stderr);
      const passV6 = spawnSync(process.execPath, [SCRIPT_PATH, '--verify', '--strict', '--target', targetChunk], {
        env: { ...process.env, VELA_PKG_PATH: pkgPath },
        encoding: 'utf8',
      });
      assert.equal(passV6.status, 0, passV6.stderr);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('14. helper tipografi V6 (theme base, metric delta, proportional named size, dan metric fallback)', () => {
    assert.equal(rt.resolveThemeBaseFontSize(null), 12);
    assert.equal(rt.resolveThemeBaseFontSize({ fontSize: Number.NaN }), 12);
    assert.equal(rt.resolveThemeBaseFontSize({ fontSize: 6 }), 9);
    assert.equal(rt.resolveThemeBaseFontSize({ fontSize: 40 }), 32);
    assert.equal(rt.resolveThemeBaseFontSize({ fontSize: 15.4 }), 15);

    assert.equal(rt.resolveCanvasMetricFontSize({ fontSize: 12 }, -1), 11);
    assert.equal(rt.resolveCanvasMetricFontSize({ fontSize: 15 }, -1), 14);
    assert.equal(rt.resolveCanvasMetricFontSize({ fontSize: 10 }, -2), 9);
    assert.equal(rt.resolveCanvasMetricFontSize({ fontSize: 32 }, 2), 32);

    assert.equal(rt.resolveProportionalNamedFontSize('small', { fontSize: 15 }), 15);
    assert.equal(rt.resolveProportionalNamedFontSize('large', { fontSize: 15 }), 23);
    assert.equal(rt.resolveProportionalNamedFontSize('tiny', { fontSize: 12 }), 10);
    assert.equal(rt.resolveProportionalNamedFontSize('tiny', { fontSize: 9 }), 9);
    assert.equal(rt.resolveProportionalNamedFontSize('huge', { fontSize: 20 }), 32);
    assert.equal(rt.resolveProportionalNamedFontSize('unknown', { fontSize: 15 }, 'small'), 15);

    assert.equal(rt.resolveTextFontSize(undefined, 'metric', { fontSize: 12 }), 12);
    assert.equal(rt.resolveTextFontSize(undefined, 'metric', { fontSize: 15 }), 15);
    assert.equal(rt.resolveTextFontSize({ size: 'large' }, 'metric', { fontSize: 15 }), 15);
    assert.equal(rt.resolveTextFontSize({ fontSize: 18 }, 'metric', { fontSize: 12 }), 18);
  });

  it('15. paintPosition menyelaraskan font dengan theme, headerGap dinamis, dan guard zona sempit', () => {
    const theme15 = { fontFamily: 'Inter', textColor: '#f0f0f0', fontSize: 15 };
    const ctxWide = createFakeCtx();
    const posWide = {
      style: { lineColor: '#fff', lineStyle: 'solid', lineWidth: 1 },
      profitColor: '#26a69a',
      lossColor: '#ef5350',
      showText: true,
      showHeader: true,
      showLossSize: true,
      showTargetLabel: true,
      showStopLabel: true,
      text: {},
      layout: () => ({ x1: 100, x2: 220, ey: 100, ty: 50, sy: 150 }),
      headerLabel: () => 'LONG · R:R 1.00',
      lossSizeLabel: () => 'Loss $10',
      targetLabel: () => 'Target +2%',
      stopLabel: () => 'Stop -2%',
    };
    rt.painterProto.paintPosition(ctxWide, posWide, {}, theme15);
    const wideTexts = ctxWide.ops.filter((o) => o.op === 'fillText');
    assert.equal(wideTexts.length, 4);
    assert.equal(wideTexts[0].state.font, '15px Inter');
    assert.equal(wideTexts[1].state.font, '14px Inter');
    // headerGap = Math.max(7, Math.round(15 * 0.75)) = 11 -> topY = 50 - 11 = 39
    assert.equal(wideTexts[1].args[2], 39);
    assert.equal(wideTexts[2].args[0], 'Target +2%');
    assert.equal(wideTexts[3].args[0], 'Stop -2%');

    // Override eksplisit pada d.text.fontSize harus menang
    const ctxOverride = createFakeCtx();
    rt.painterProto.paintPosition(ctxOverride, { ...posWide, text: { fontSize: 18 } }, {}, theme15);
    assert.equal(ctxOverride.ops.find((o) => o.op === 'fillText')?.state.font, '18px Inter');

    // Zona tinggi terlalu sempit -> sembunyikan Target & Stop
    const ctxShort = createFakeCtx();
    rt.painterProto.paintPosition(ctxShort, {
      ...posWide,
      layout: () => ({ x1: 100, x2: 220, ey: 100, ty: 88, sy: 112 }),
    }, {}, theme15);
    const shortLabels = ctxShort.ops.filter((o) => o.op === 'fillText').map((o) => o.args[0]);
    assert.equal(shortLabels.includes('Target +2%'), false);
    assert.equal(shortLabels.includes('Stop -2%'), false);

    // Zona lebar terlalu sempit (< 48px) -> sembunyikan Target & Stop
    const ctxNarrow = createFakeCtx();
    rt.painterProto.paintPosition(ctxNarrow, {
      ...posWide,
      layout: () => ({ x1: 100, x2: 140, ey: 100, ty: 40, sy: 160 }),
    }, {}, theme15);
    const narrowLabels = ctxNarrow.ops.filter((o) => o.op === 'fillText').map((o) => o.args[0]);
    assert.equal(narrowLabels.includes('Target +2%'), false);
    assert.equal(narrowLabels.includes('Stop -2%'), false);
  });

  it('16. paintMeasureBox, paintPriceNote, paintPriceLabel memakai fallback metric dari theme', () => {
    const theme = { fontFamily: 'Inter', textColor: '#fff', background: '#111', fontSize: 15 };

    const ctxMeasure = createFakeCtx();
    rt.painterProto.paintMeasureBox(ctxMeasure, {
      style: { lineColor: '#fff', lineStyle: 'solid', lineWidth: 1 },
      text: {},
      isUp: () => true,
      handlePoints: () => [[10, 10], [150, 120]],
      measureLabel: () => ['+100 (+1%)', '5 bars'],
    }, {}, theme);
    assert.equal(ctxMeasure.ops.find((o) => o.op === 'fillText')?.state.font, '15px Inter');

    const ctxNote = createFakeCtx();
    rt.painterProto.paintPriceNote(ctxNote, {
      style: { lineColor: '#fff', lineStyle: 'solid', lineWidth: 1 },
      text: {},
      anchors: [{ price: 2500 }],
      points: () => [[10, 10], [80, 40]],
    }, {}, theme);
    assert.equal(ctxNote.ops.find((o) => o.op === 'fillText')?.state.font, '15px Inter');

    const ctxLabel = createFakeCtx();
    rt.painterProto.paintPriceLabel(ctxLabel, {
      style: { lineColor: '#fff', lineStyle: 'solid', lineWidth: 1 },
      text: { fontSize: 19 },
      anchors: [{ price: 2500 }],
      handlePoints: () => [[10, 10]],
    }, {}, theme);
    assert.equal(ctxLabel.ops.find((o) => o.op === 'fillText')?.state.font, '19px Inter');
  });

  it('17. paintFibRatios, paintRadialFib, dan paintMachFigure menskalakan font secara proporsional', () => {
    const theme = { fontFamily: 'Inter', textColor: '#fff', fontSize: 15 };

    const ctxFib = createFakeCtx();
    rt.painterProto.paintFibRatios(ctxFib, {
      style: { lineColor: '#fff', lineWidth: 1 },
      numbersSize: 'small',
      labelsSize: 'large',
      fillBands: () => [],
      entryLines: () => [{
        x1: 0, y1: 10, x2: 100, y2: 10,
        color: '#26a69a',
        numberText: '0.618', numberX: 102, numberY: 10, numberAlign: 'left',
        label: 'OTE', labelX: 50, labelY: 10,
      }],
    }, {}, theme);
    const fibTexts = ctxFib.ops.filter((o) => o.op === 'fillText');
    assert.equal(fibTexts[0].state.font, '15px Inter');
    assert.equal(fibTexts[1].state.font, '23px Inter');

    const ctxRadial = createFakeCtx();
    rt.painterProto.paintRadialFib(ctxRadial, {
      style: { lineColor: '#fff', lineWidth: 1 },
      numbersSize: 'small',
      levels: [{ enabled: true, ratio: 0.618, color: '#26a69a' }],
      radial: () => ({ cx: 50, cy: 50, R0: 100, a0: 0, a1: Math.PI }),
      boundingLines: () => [],
    }, {}, theme);
    assert.equal(ctxRadial.ops.find((o) => o.op === 'fillText')?.state.font, '15px Inter');

    const ctxMach = createFakeCtx();
    rt.painterProto.paintMachFigure(ctxMach, {
      style: { lineColor: '#fff', lineWidth: 1 },
      showRatios: true,
      geom: () => ({
        circles: [{ cx: 50, cy: 50, r: 20, color: '#fff', ratio: 1 }],
        rays: [],
        noseX: 0,
        noseY: 0,
        fx: 1,
        fy: 0,
      }),
    }, {}, theme);
    assert.equal(ctxMach.ops.find((o) => o.op === 'fillText')?.state.font, '15px Inter');
  });

  it('18. paintInfoLine menerima theme, memakai theme.monoFontFamily, dan menghitung bh dinamis', () => {
    assert.equal(
      patched.includes('this.paintInfoLine(ctx, d, proj, theme);'),
      true,
      'Callsite paintInfoLine wajib meneruskan theme'
    );
    const ctxMono = createFakeCtx({ charWidth: 8 });
    const infoDrawing = {
      style: { lineColor: '#fff', lineWidth: 1 },
      anchors: [{ time: 1000, price: 100 }, { time: 2000, price: 110 }],
      handlePoints: () => [[10, 100], [110, 50]],
    };
    const proj = { barsBetween: () => 10 };
    rt.painterProto.paintInfoLine(ctxMono, infoDrawing, proj, {
      fontFamily: 'Inter',
      monoFontFamily: "'JetBrains Mono', monospace",
      fontSize: 15,
    });
    const textOp = ctxMono.ops.find((o) => o.op === 'fillText');
    assert.equal(textOp?.state.font, "14px 'JetBrains Mono', monospace");
    const boxOp = ctxMono.ops.find((o) => o.op === 'roundRect');
    // bh = Math.max(18, Math.round(14 * 1.6)) = 22
    assert.equal(boxOp?.args[3], 22);

    // Fallback tanpa theme.monoFontFamily
    const ctxFallback = createFakeCtx({ charWidth: 8 });
    rt.painterProto.paintInfoLine(ctxFallback, infoDrawing, proj, { fontSize: 12 });
    assert.equal(ctxFallback.ops.find((o) => o.op === 'fillText')?.state.font, '11px monospace');
    assert.equal(ctxFallback.ops.find((o) => o.op === 'roundRect')?.args[3], 18);
  });

  it('19. regression channel, magnifier, placement hint, pattern, trend angle, dan quick measure dinamis', () => {
    const theme = { fontFamily: 'Inter', textColor: '#fff', background: '#111', fontSize: 15 };

    // Regression channel: fs = 14, badgeH = Math.max(16, Math.round(14 * 1.45)) = 20
    const ctxReg = createFakeCtx();
    rt.painterProto.paintRegressionChannel(ctxReg, {
      style: { lineWidth: 1 },
      reg: { upperFill: '#000', lowerFill: '#000', upperColor: '#fff', upperStyle: 'solid', lowerColor: '#fff', lowerStyle: 'solid', midColor: '#fff', midStyle: 'solid' },
      layout: () => ({ x0: 100, x1: 200, midY0: 100, midY1: 100, upperY0: 80, upperY1: 80, lowerY0: 120, lowerY1: 120, showR2: true, r2: 0.91 }),
    }, {}, theme);
    assert.equal(ctxReg.ops.find((o) => o.op === 'fillText')?.state.font, '14px Inter');
    assert.equal(ctxReg.ops.find((o) => o.op === 'roundRect')?.args[3], 20);

    // Magnifier chip: fs = 13, chipH = Math.max(17, Math.round(13 * 1.6)) = 21
    const ctxMag = createFakeCtx();
    const magDrawing = {
      paneId: 'main',
      style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
      magnifier: { timeframe: '5m' },
      anchors: [{ time: 0 }, { time: 1000 }],
      rect: () => ({ x1: 10, y1: 10, x2: 200, y2: 120 }),
      chipRect: null as null | { h: number },
    };
    rt.painterProto.paintMagnifier(ctxMag, magDrawing, { height: 400, barsBetween: () => 5, paneRect: () => ({ top: 0, height: 400 }) }, theme);
    assert.equal(ctxMag.ops.find((o) => o.op === 'fillText')?.state.font, '13px Inter');
    assert.equal(magDrawing.chipRect?.h, 21);

    // Magnifier notice: fs = 14
    const ctxNotice = createFakeCtx();
    rt.painterProto.paintMagnifierNotice(ctxNotice, 'Loading...', 0, 0, 120, 60, theme);
    assert.equal(ctxNotice.ops.find((o) => o.op === 'fillText')?.state.font, '14px Inter');

    // Placement hint: fs = 14, pillH = Math.max(22, Math.round(14 * 2.1)) = 29
    const ctxHint = createFakeCtx();
    rt.painterProto.paintPlacementHint(ctxHint, 'Drag area', theme, 400, 300);
    assert.equal(ctxHint.ops.find((o) => o.op === 'fillText')?.state.font, '14px Inter');
    assert.equal(ctxHint.ops.find((o) => o.op === 'roundRect')?.args[3], 29);

    // Pattern: vertex/name bold 15px, ratio 14px
    const ctxPat = createFakeCtx();
    rt.painterProto.paintPattern(ctxPat, {
      style: { lineColor: '#fff', lineWidth: 1 },
      handlePoints: () => [[10, 100], [60, 40], [110, 100]],
      valid: () => true,
      fillTriangles: () => [],
      necklineIndices: () => null,
      vertexLabels: () => ['X', 'A', 'B'],
      legRatios: () => true,
      ratioAt: () => 0.618,
      ratioOk: () => true,
      patternName: () => 'Gartley',
    }, {}, theme);
    const patTexts = ctxPat.ops.filter((o) => o.op === 'fillText');
    assert.equal(patTexts[0].state.font, 'bold 15px Inter');
    assert.equal(patTexts.find((o) => o.args[0] === '0.618')?.state.font, '14px Inter');
    assert.equal(patTexts.find((o) => String(o.args[0]).startsWith('Gartley'))?.state.font, 'bold 15px Inter');

    // Trend angle: fs = 14
    const ctxAngle = createFakeCtx();
    rt.painterProto.paintTrendAngle(ctxAngle, {
      style: { lineColor: '#fff', lineWidth: 1 },
      handlePoints: () => [[10, 100], [110, 50]],
    }, {}, theme);
    assert.equal(ctxAngle.ops.find((o) => o.op === 'fillText')?.state.font, '14px Inter');

    // Quick Measure: fs = 15, lh = Math.round(15 * 1.35) = 20, h = 2 * 20 + 8 = 48
    const ctxQm = createFakeCtx();
    rt.quickMeasureProto.paintLabel(ctxQm, { height: 400 }, theme, 200, 100, 150, '#26a69a', ['+10 (+1%)', '5 bars · 1h']);
    const qmTexts = ctxQm.ops.filter((o) => o.op === 'fillText');
    assert.equal(qmTexts[0].state.font, '15px Inter');
    const qmBox = ctxQm.ops.find((o) => o.op === 'roundRect');
    assert.equal(qmBox?.args[3], 48);
    // y = 150 + 8 = 158; baris 0: 158 + 4 + 20 / 2 = 172
    assert.equal(qmTexts[0].args[2], 172);
    assert.equal(qmTexts[1].args[2], 192);
  });

  it('20. patch dari sumber mentah Vela 0.8.3 dan upgrade dari V1 menghasilkan output identik dengan V5 -> V6', () => {
    const v5Source = reconstructV5Source(VELA_CHUNK_SOURCE);

    // Rekonstruksi file mentah Vela 0.8.3 dari V5
    const v5HelpersBlock = extractBlock(
      v5Source,
      LEGACY_PATCH_MARKER_V5,
      'function autoFontSize('
    );
    const v5LabelLayoutBlock = extractBlock(
      v5Source,
      'function normalizeLabelHAlign(',
      '// src/renderers/native/drawings/DrawingHitTester.ts'
    );
    const v5PaintLabelBlock = extractBlock(
      v5Source,
      '  paintLabel(ctx, d, proj, theme) {',
      '  /** Frame a plain text label'
    );
    const v5DblClickBlock = extractBlock(
      v5Source,
      '  dblClick(x, y) {',
      '  /** Keyboard pre-empt:'
    );

    const rawSource = v5Source
      .replace(v5HelpersBlock, '')
      .replaceAll('const fs = resolveTextFontSize(text, "normal");', 'const fs = namedFontSize(text?.size ?? "normal");')
      .replaceAll('const fs = resolveTextFontSize(d.text, "normal");', 'const fs = namedFontSize(d.text?.size ?? "normal");')
      .replace(
        v5LabelLayoutBlock,
        `function labelLayout(d, proj) {
  const text = d.text;
  if (!text) return null;
  const pts = d.handlePoints(proj);
  const lines = text.value.split("\\n").length;
  const lh = labelLineHeight(namedFontSize(text.size));
  switch (d.type) {
    case "text":
      return pts[0] ? { x: pts[0][0] + 2, top: pts[0][1] + 2, align: "left" } : null;
    case "hline":
      return pts[0] ? { x: pts[0][0] + 8, top: pts[0][1] - 4 - lh * lines, align: "left" } : null;
    // above the line
    case "trendline":
    case "ray":
    case "extendedline":
    case "infoline":
    case "trendangle": {
      if (pts.length < 2) return null;
      const [x1, y1] = pts[0];
      const [x2, y2] = pts[1];
      return {
        x: 0,
        top: -6 - lh * lines,
        align: "center",
        rotate: { angle: uprightLineAngle(x1, y1, x2, y2), cx: (x1 + x2) / 2, cy: (y1 + y2) / 2 }
      };
    }
    case "box": {
      if (pts.length < 2) return null;
      return { x: (pts[0][0] + pts[1][0]) / 2, top: (pts[0][1] + pts[1][1]) / 2 - lh * lines / 2, align: "center" };
    }
    default:
      return pts[0] ? { x: pts[0][0], top: pts[0][1], align: "left" } : null;
  }
}

`
      )
      .replace(
        v5PaintLabelBlock,
        `  paintLabel(ctx, d, proj, theme) {
    const text = d.text;
    if (!text || !text.value || d.id === this.targets.mutedLabel) return;
    const layout = labelLayout(d, proj);
    if (!layout) return;
    const fs = namedFontSize(text.size);
    ctx.save();
    if (layout.rotate) {
      ctx.translate(layout.rotate.cx, layout.rotate.cy);
      ctx.rotate(layout.rotate.angle);
    }
    ctx.font = \`\${text.bold ? "bold " : ""}\${text.italic ? "italic " : ""}\${fs}px \${theme.fontFamily}\`;
    ctx.textBaseline = "top";
    ctx.textAlign = layout.align;
    ctx.fillStyle = text.color ?? theme.textColor;
    const lh = labelLineHeight(fs);
    const lines = text.value.split("\\n");
    lines.forEach((line, i) => ctx.fillText(line, layout.x, layout.top + i * lh));
    if (d.type === "text") this.paintTextFrame(ctx, d.id, layout.x, layout.top, lines, fs, theme);
    ctx.restore();
  }
`
      )
      .replace(
        v5DblClickBlock,
        `  dblClick(x, y) {
    if (this.interaction.finishPlacing(true)) return true;
    const hit = topDrawingAt(this.drawings, x, y, this.deps.projector(), HIT_TOLERANCE);
    if (isInlineEditable(hit)) {
      this.editTextInline(hit.id);
      return true;
    }
    return hit != null;
  }
`
      )
      .replace(
        '    if (d instanceof MeasureBox) {\n      this.paintMeasureBox(ctx, d, proj, theme);\n      this.paintLabel(ctx, d, proj, theme);\n      return;\n    }',
        '    if (d instanceof MeasureBox) {\n      this.paintMeasureBox(ctx, d, proj, theme);\n      return;\n    }'
      );

    assert.equal(verifyVelaTextPatch(rawSource).ok, false);
    const fromRaw = applyVelaTextPatch(rawSource);
    assert.equal(fromRaw.alreadyPatched, false);
    assert.equal(verifyVelaTextPatch(fromRaw.content).ok, true);
    assert.equal(fromRaw.content, patched, 'Patch dari raw Vela 0.8.3 wajib identik dengan upgrade V5 -> V6');

    const secondRaw = applyVelaTextPatch(fromRaw.content);
    assert.equal(secondRaw.alreadyPatched, true);
    assert.equal(secondRaw.content, patched);

    // Rekonstruksi V1 dari V5 lalu uji upgrade V1 -> V6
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
    const v2PillSnippet = v1PillSnippet
      .replace('if (bgFill || (borderColor && borderWidth > 0)) {', 'if (bgFill) {')
      .replace('        if (bgFill) {\n          ctx.fillStyle = bgFill;\n          ctx.fill();\n        }', '        ctx.fillStyle = bgFill;\n        ctx.fill();');
    const syntheticV1 = v5Source
      .replace(LEGACY_PATCH_MARKER_V5, LEGACY_PATCH_MARKER_V1)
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
    const fromV1 = applyVelaTextPatch(syntheticV1);
    assert.equal(fromV1.alreadyPatched, false);
    assert.equal(fromV1.content.includes(LEGACY_PATCH_MARKER_V1), false);
    assert.equal(verifyVelaTextPatch(fromV1.content).ok, true);
    assert.equal(fromV1.content, patched, 'Upgrade V1 -> V6 wajib identik dengan upgrade V5 -> V6');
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

    // datepricerange tanpa fontSize eksplisit wajib mengikuti theme.fontSize di paintLabel maupun labelLayout
    const ctxDateRange = createFakeCtx();
    rt.painterProto.paintLabel(
      ctxDateRange,
      {
        id: 'dpr-1',
        type: 'datepricerange',
        paneId: 'price',
        text: { value: 'Swing', hAlign: 'center' },
        handlePoints: () => [[100, 100], [300, 260]],
      },
      proj,
      { fontFamily: 'Inter', textColor: '#fff', fontSize: 18 }
    );
    assert.equal(ctxDateRange.ops.find((o) => o.op === 'fillText')?.state.font, '18px Inter');

    const ctxDateRangeEnum = createFakeCtx();
    rt.painterProto.paintLabel(
      ctxDateRangeEnum,
      {
        id: 'dpr-2',
        type: 'datepricerange',
        paneId: 'price',
        text: { value: 'Swing', size: 'large', hAlign: 'center' },
        handlePoints: () => [[100, 100], [300, 260]],
      },
      proj,
      { fontFamily: 'Inter', textColor: '#fff', fontSize: 15 }
    );
    assert.equal(ctxDateRangeEnum.ops.find((o) => o.op === 'fillText')?.state.font, '15px Inter');

    const ctxDateRangeOverride = createFakeCtx();
    rt.painterProto.paintLabel(
      ctxDateRangeOverride,
      {
        id: 'dpr-3',
        type: 'datepricerange',
        paneId: 'price',
        text: { value: 'Swing', fontSize: 22, hAlign: 'center' },
        handlePoints: () => [[100, 100], [300, 260]],
      },
      proj,
      { fontFamily: 'Inter', textColor: '#fff', fontSize: 15 }
    );
    assert.equal(ctxDateRangeOverride.ops.find((o) => o.op === 'fillText')?.state.font, '22px Inter');

    const measureBottom = rt.labelLayout(
      {
        type: 'datepricerange',
        paneId: 'price',
        text: { value: 'Swing', hAlign: 'center', vAlign: 'bottom' },
        handlePoints: () => [[100, 100], [300, 260]],
      },
      proj,
      undefined,
      { fontSize: 20 }
    );
    assert.equal(measureBottom.top, 260 - 6 - rt.labelLineHeight(20));

    // Drawing non-metrik tanpa fontSize/size tetap jatuh ke 14px (normal)
    const ctxNonMetric = createFakeCtx();
    rt.painterProto.paintLabel(
      ctxNonMetric,
      {
        id: 'box-1',
        type: 'box',
        paneId: 'price',
        text: { value: 'Zone', hAlign: 'center' },
        handlePoints: () => [[100, 100], [300, 260]],
      },
      proj,
      { fontFamily: 'Inter', textColor: '#fff', fontSize: 18 }
    );
    assert.equal(ctxNonMetric.ops.find((o) => o.op === 'fillText')?.state.font, '14px Inter');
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
