#!/usr/bin/env node
/**
 * Patch idempoten untuk renderer teks drawing `@luxalgo/vela@0.8.3`.
 *
 * Transformasi yang diterapkan pada `dist/chunk-HMHA733L.js`:
 * 1. Menambahkan `resolveTextFontSize(text, fallbackSize)` serta memakainya di
 *    `paintLabel`, `paintBubble`, `measureText`, `paintPriceNote`, `paintPriceLabel`,
 *    `inlineEditorCss`, dan `labelLayout`.
 * 2. Menambahkan helper `wrapTextLines(ctx, value, maxWidth)` dan
 *    `resolveTextBackgroundFill(text)`.
 * 3. Memutakhirkan `labelLayout(d, proj, ctx)` untuk alignment 3x3 pada `box`,
 *    anchor viewport `paneRect` pada `hline`/`hray`/`vline`, garis miring kiri-ke-kanan,
 *    serta bounding box pada `circle`/`rotatedrect`/`ellipse`/`triangle`/`parallelchannel`.
 * 4. Memutakhirkan `paintLabel(ctx, d, proj, theme)` untuk font presisi, word-wrap,
 *    clipping, serta Text Background Pill opsional dengan border tipis.
 * 5. Menambahkan hook event `trawangan:edit-drawing-text` pada `UserDrawingController.dblClick`.
 * 6. (V6) Menyelaraskan teks metrik & anotasi otomatis kanvas (`paintPosition`,
 *    `paintMeasureBox`, `paintPriceNote`, `paintPriceLabel`, `paintFibRatios`,
 *    `paintRadialFib`, `paintMachFigure`, `paintRegressionChannel`, `paintMagnifier`,
 *    `paintMagnifierNotice`, `paintPlacementHint`, `paintPattern`, `paintInfoLine`,
 *    `paintTrendAngle`, dan Quick Measure) ke baseline `theme.fontSize` serta
 *    `theme.monoFontFamily` dengan dimensi badge dinamis dan guard zona sempit.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const LEGACY_PATCH_MARKER_V1 = '/* TRAWANGAN_VELA_TEXT_PATCH_V1 */';
export const LEGACY_PATCH_MARKER_V2 = '/* TRAWANGAN_VELA_TEXT_PATCH_V2 */';
export const LEGACY_PATCH_MARKER_V3 = '/* TRAWANGAN_VELA_TEXT_PATCH_V3 */';
export const LEGACY_PATCH_MARKER_V4 = '/* TRAWANGAN_VELA_TEXT_PATCH_V4 */';
export const LEGACY_PATCH_MARKER_V5 = '/* TRAWANGAN_VELA_TEXT_PATCH_V5 */';
export const PATCH_MARKER = '/* TRAWANGAN_VELA_TEXT_PATCH_V6 */';
export const EXPECTED_VELA_VERSION = '0.8.3';

const DEFAULT_CHUNK_REL = path.join('node_modules', '@luxalgo', 'vela', 'dist', 'chunk-HMHA733L.js');
const DEFAULT_PKG_REL = path.join('node_modules', '@luxalgo', 'vela', 'package.json');

const NAMED_FONT_SIZE_ANCHOR = `function namedFontSize(size) {
  switch (size) {
    case "tiny":
      return 10;
    case "small":
      return 12;
    case "large":
      return 18;
    case "huge":
      return 28;
    case "normal":
      return 14;
    default:
      return 0;
  }
}`;

const HELPERS_ADDITION = `${NAMED_FONT_SIZE_ANCHOR}
${PATCH_MARKER}
function resolveTextFontSize(text, fallbackSize = "normal") {
  const raw = text?.fontSize;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(8, Math.min(48, Math.round(raw)));
  }
  return namedFontSize(text?.size ?? fallbackSize) || 14;
}
function wrapTextLines(ctx, value, maxWidth) {
  const rawLines = String(value ?? "").split("\\n");
  if (!ctx || typeof ctx.measureText !== "function" || !(maxWidth > 24)) {
    return rawLines;
  }
  const out = [];
  for (const rawLine of rawLines) {
    if (rawLine.trim() === "") {
      out.push("");
      continue;
    }
    const words = rawLine.split(/\\s+/).filter(Boolean);
    let current = "";
    for (const word of words) {
      if (!current) {
        current = word;
        continue;
      }
      const candidate = current + " " + word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
  }
  return out.length > 0 ? out : [""];
}
function resolveTextBackgroundFill(text) {
  const raw = typeof text?.backgroundColor === "string" ? text.backgroundColor.trim() : "";
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === "transparent" || lower === "rgba(0, 0, 0, 0)" || lower === "rgba(0,0,0,0)") return null;
  const parsed = parseColor2(raw);
  if (!parsed) return raw;
  if (parsed.a <= 0) return null;
  const hasExplicitOpacity = typeof text?.backgroundOpacity === "number" && Number.isFinite(text.backgroundOpacity);
  const hasEmbeddedAlpha = /^rgba\\(/i.test(raw) || /^#[0-9a-f]{8}$/i.test(raw);
  const alpha = hasExplicitOpacity
    ? Math.max(0, Math.min(1, text.backgroundOpacity))
    : hasEmbeddedAlpha
      ? Math.max(0, Math.min(1, parsed.a))
      : 0.75;
  if (alpha <= 0) return null;
  return \`rgba(\${parsed.r}, \${parsed.g}, \${parsed.b}, \${alpha})\`;
}`;

const OLD_CALLSITE_FS = 'const fs = namedFontSize(text?.size ?? "normal");';
const NEW_CALLSITE_FS = 'const fs = resolveTextFontSize(text, "normal");';
const EXPECTED_CALLSITE_FS_COUNT = 5;

const OLD_LABEL_LAYOUT = `function labelLayout(d, proj) {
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
}`;

const NEW_LABEL_LAYOUT = `function normalizeLabelHAlign(value, fallback) {
  if (value === "left" || value === "right" || value === "center") return value;
  return fallback;
}
function normalizeLabelVAlign(value, fallback) {
  if (value === "top" || value === "bottom" || value === "center") return value;
  return fallback;
}
function labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx, defaultVAlign = "center") {
  const padX = 8;
  const padY = 6;
  const boxW = Math.max(0, maxX - minX);
  const boxH = Math.max(0, maxY - minY);
  const maxWidth = Math.max(0, boxW - padX * 2);
  const hAlign = normalizeLabelHAlign(text.hAlign, "center");
  const vAlign = normalizeLabelVAlign(text.vAlign, defaultVAlign);
  const actualLines = ctx && maxWidth > 24 ? wrapTextLines(ctx, text.value ?? "", maxWidth).length : linesCount;
  const totalH = lh * actualLines;
  const x = hAlign === "left" ? minX + padX : hAlign === "right" ? maxX - padX : (minX + maxX) / 2;
  const top = vAlign === "top" ? minY + padY : vAlign === "bottom" ? maxY - padY - totalH : (minY + maxY) / 2 - totalH / 2;
  return {
    x,
    top,
    align: hAlign,
    vAlign,
    maxWidth: maxWidth > 24 ? maxWidth : undefined,
    clip: { x: minX, y: minY, w: boxW, h: boxH },
    box: { x: minX, y: minY, w: boxW, h: boxH, padX, padY }
  };
}
function labelLayout(d, proj, ctx) {
  const text = d.text;
  if (!text) return null;
  const pts = d.handlePoints(proj);
  const rawLines = String(text.value ?? "").split("\\n");
  const linesCount = Math.max(1, rawLines.length);
  const lh = labelLineHeight(resolveTextFontSize(text));
  const totalH = lh * linesCount;
  const rect = proj?.paneRect?.(d.paneId) ?? null;
  // Vela native paneRect mengembalikan { top, height } tanpa x/y/width; fallback mendukung keduanya
  const paneX = Number.isFinite(rect?.x) ? rect.x : 0;
  const paneW = Number.isFinite(rect?.width) ? rect.width : (Number.isFinite(proj?.width) ? proj.width : null);
  const paneY = Number.isFinite(rect?.top) ? rect.top : (Number.isFinite(rect?.y) ? rect.y : 0);
  const paneH = Number.isFinite(rect?.height) ? rect.height : (Number.isFinite(proj?.height) ? proj.height : null);
  switch (d.type) {
    case "text":
      return pts[0] ? { x: pts[0][0] + 2, top: pts[0][1] + 2, align: "left" } : null;
    case "hline":
    case "crossline": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "left");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const x = paneW !== null
        ? hAlign === "left" ? paneX + 10 : hAlign === "right" ? paneX + paneW - 10 : paneX + paneW / 2
        : pts[0][0] + 8;
      const y = pts[0][1];
      const top = vAlign === "center" ? y - totalH / 2 : vAlign === "bottom" ? y + 4 : y - 4 - totalH;
      return { x, top, align: hAlign, vAlign };
    }
    case "hray": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "left");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const leftX = paneW !== null ? Math.max(paneX + 10, pts[0][0] + 8) : pts[0][0] + 8;
      const rightX = paneW !== null ? Math.max(leftX, paneX + paneW - 10) : leftX;
      const x = hAlign === "left" ? leftX : hAlign === "right" ? rightX : (leftX + rightX) / 2;
      const y = pts[0][1];
      const top = vAlign === "center" ? y - totalH / 2 : vAlign === "bottom" ? y + 4 : y - 4 - totalH;
      return { x, top, align: hAlign, vAlign };
    }
    case "vline": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "right");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const px = pts[0][0];
      const x = hAlign === "left" ? px - 6 : hAlign === "right" ? px + 6 : px;
      const align = hAlign === "left" ? "right" : hAlign === "right" ? "left" : "center";
      const top = paneH !== null
        ? vAlign === "top" ? paneY + 10 : vAlign === "bottom" ? paneY + paneH - 10 - totalH : paneY + paneH / 2 - totalH / 2
        : pts[0][1] + 10;
      return { x, top, align, vAlign };
    }
    case "trendline":
    case "ray":
    case "extendedline":
    case "infoline":
    case "trendangle":
    case "arrow": {
      if (pts.length < 2) return null;
      // Urutkan titik kiri-ke-kanan secara visual agar "left" selalu berada di sisi kiri
      const [pL, pR] = pts[0][0] <= pts[1][0] ? [pts[0], pts[1]] : [pts[1], pts[0]];
      const hAlign = normalizeLabelHAlign(text.hAlign, "center");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const t = hAlign === "left" ? 0.15 : hAlign === "right" ? 0.85 : 0.5;
      const cx = pL[0] + (pR[0] - pL[0]) * t;
      const cy = pL[1] + (pR[1] - pL[1]) * t;
      const top = vAlign === "center" ? -totalH / 2 : vAlign === "bottom" ? 6 : -6 - totalH;
      return {
        x: 0,
        top,
        align: hAlign,
        vAlign,
        rotate: { angle: uprightLineAngle(pL[0], pL[1], pR[0], pR[1]), cx, cy }
      };
    }
    case "box": {
      if (pts.length < 2) return null;
      const minX = Math.min(pts[0][0], pts[1][0]);
      const maxX = Math.max(pts[0][0], pts[1][0]);
      const minY = Math.min(pts[0][1], pts[1][1]);
      const maxY = Math.max(pts[0][1], pts[1][1]);
      return labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx);
    }
    case "circle": {
      if (pts.length < 2) return null;
      const cx = pts[0][0];
      const cy = pts[0][1];
      const r = Math.hypot(pts[1][0] - cx, pts[1][1] - cy);
      return labelLayoutBox(cx - r, cy - r, cx + r, cy + r, text, lh, linesCount, ctx);
    }
    case "rotatedrect":
    case "ellipse":
    case "triangle":
    case "parallelchannel":
    case "disjointchannel":
    case "flattopbottom":
    case "regressionchannel":
    case "fibretracement":
    case "fibextension":
    case "fibextensiontrend":
    case "fibchannel":
    case "fibfan":
    case "gannbox":
    case "gannsquare":
    case "datepricerange": {
      if (pts.length < 2) return null;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1];
        if (p[1] > maxY) maxY = p[1];
      }
      return labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx, d.type === "datepricerange" ? "top" : "center");
    }
    default:
      return pts[0] ? { x: pts[0][0], top: pts[0][1], align: "left" } : null;
  }
}`;

const OLD_PAINT_LABEL = `  paintLabel(ctx, d, proj, theme) {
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
  }`;

const NEW_PAINT_LABEL = `  paintLabel(ctx, d, proj, theme) {
    const text = d.text;
    if (!text || !text.value || d.id === this.targets.mutedLabel) return;
    const fs = resolveTextFontSize(text);
    const lh = labelLineHeight(fs);
    ctx.save();
    ctx.font = \`\${text.bold ? "bold " : ""}\${text.italic ? "italic " : ""}\${fs}px \${theme.fontFamily}\`;
    const layout = labelLayout(d, proj, ctx);
    if (!layout) {
      ctx.restore();
      return;
    }
    if (layout.clip) {
      ctx.beginPath();
      ctx.rect(layout.clip.x, layout.clip.y, layout.clip.w, layout.clip.h);
      ctx.clip();
    }
    if (layout.rotate) {
      ctx.translate(layout.rotate.cx, layout.rotate.cy);
      ctx.rotate(layout.rotate.angle);
    }
    const lines = layout.maxWidth ? wrapTextLines(ctx, text.value, layout.maxWidth) : String(text.value).split("\\n");
    let top = layout.top;
    if (layout.box && layout.vAlign) {
      const totalH = lines.length * lh;
      const b = layout.box;
      top = layout.vAlign === "top"
        ? b.y + b.padY
        : layout.vAlign === "bottom"
          ? b.y + b.h - b.padY - totalH
          : b.y + b.h / 2 - totalH / 2;
    }
    const bgFill = resolveTextBackgroundFill(text);
    const borderWidth = typeof text.borderWidth === "number" && Number.isFinite(text.borderWidth) && text.borderWidth > 0 ? text.borderWidth : 0;
    const borderColor = typeof text.borderColor === "string" && text.borderColor.trim() ? text.borderColor.trim() : null;
    if (bgFill) {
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
    }
    ctx.textBaseline = "top";
    ctx.textAlign = layout.align;
    ctx.fillStyle = text.color ?? theme.textColor;
    lines.forEach((line, i) => ctx.fillText(line, layout.x, top + i * lh));
    if (d.type === "text") this.paintTextFrame(ctx, d.id, layout.x, top, lines, fs, theme);
    ctx.restore();
  }`;

const OLD_DBL_CLICK = `  dblClick(x, y) {
    if (this.interaction.finishPlacing(true)) return true;
    const hit = topDrawingAt(this.drawings, x, y, this.deps.projector(), HIT_TOLERANCE);
    if (isInlineEditable(hit)) {
      this.editTextInline(hit.id);
      return true;
    }
    return hit != null;
  }`;

const NEW_DBL_CLICK = `  dblClick(x, y) {
    if (this.interaction.finishPlacing(true)) return true;
    const hit = topDrawingAt(this.drawings, x, y, this.deps.projector(), HIT_TOLERANCE);
    if (hit != null && this.overlayHost && typeof CustomEvent === "function") {
      const ev = new CustomEvent("trawangan:edit-drawing-text", {
        bubbles: true,
        cancelable: true,
        detail: { id: hit.id, type: hit.type }
      });
      if (!this.overlayHost.dispatchEvent(ev)) {
        return true;
      }
    }
    if (isInlineEditable(hit)) {
      this.editTextInline(hit.id);
      return true;
    }
    return hit != null;
  }`;

/**
 * Menghitung jumlah kemunculan substring secara eksak.
 * @param {string} haystack
 * @param {string} needle
 * @returns {number}
 */
function countOccurrences(haystack, needle) {
  let count = 0;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count += 1;
    pos += needle.length;
  }
  return count;
}

const OLD_V1_PILL_BLOCK = `    if (bgFill || (borderColor && borderWidth > 0)) {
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

const NEW_V2_PILL_BLOCK = `    if (bgFill) {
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

const OLD_MEASURE_BOX_CALL = `    if (d instanceof MeasureBox) {
      this.paintMeasureBox(ctx, d, proj, theme);
      return;
    }`;

const NEW_MEASURE_BOX_CALL = `    if (d instanceof MeasureBox) {
      this.paintMeasureBox(ctx, d, proj, theme);
      this.paintLabel(ctx, d, proj, theme);
      return;
    }`;

const OLD_V2_HLINE_CASE = `    case "hline": {
      if (!pts[0]) return null;`;
const NEW_V3_HLINE_CASE = `    case "hline":
    case "crossline": {
      if (!pts[0]) return null;`;

const OLD_V2_MULTI_CASE = `    case "rotatedrect":
    case "ellipse":
    case "triangle":
    case "parallelchannel": {`;

const NEW_V3_MULTI_CASE = `    case "rotatedrect":
    case "ellipse":
    case "triangle":
    case "parallelchannel":
    case "disjointchannel":
    case "flattopbottom":
    case "regressionchannel":
    case "fibretracement":
    case "fibextension":
    case "fibextensiontrend":
    case "fibchannel":
    case "fibfan":
    case "gannbox":
    case "gannsquare":
    case "datepricerange": {`;

const OLD_V3_PANE_GEOM_BLOCK = `  const rect = proj?.paneRect?.(d.paneId) ?? null;
  switch (d.type) {
    case "text":
      return pts[0] ? { x: pts[0][0] + 2, top: pts[0][1] + 2, align: "left" } : null;
    case "hline":
    case "crossline": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "left");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const x = rect
        ? hAlign === "left" ? rect.x + 10 : hAlign === "right" ? rect.x + rect.width - 10 : rect.x + rect.width / 2
        : pts[0][0] + 8;
      const y = pts[0][1];
      const top = vAlign === "center" ? y - totalH / 2 : vAlign === "bottom" ? y + 4 : y - 4 - totalH;
      return { x, top, align: hAlign, vAlign };
    }
    case "hray": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "left");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const leftX = pts[0][0] + 8;
      const rightX = rect ? rect.x + rect.width - 10 : leftX;
      const x = hAlign === "left" ? leftX : hAlign === "right" ? rightX : (leftX + rightX) / 2;
      const y = pts[0][1];
      const top = vAlign === "center" ? y - totalH / 2 : vAlign === "bottom" ? y + 4 : y - 4 - totalH;
      return { x, top, align: hAlign, vAlign };
    }
    case "vline": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "right");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const px = pts[0][0];
      const x = hAlign === "left" ? px - 6 : hAlign === "right" ? px + 6 : px;
      const align = hAlign === "left" ? "right" : hAlign === "right" ? "left" : "center";
      const top = rect
        ? vAlign === "top" ? rect.y + 10 : vAlign === "bottom" ? rect.y + rect.height - 10 - totalH : rect.y + rect.height / 2 - totalH / 2
        : pts[0][1] + 10;
      return { x, top, align, vAlign };
    }`;

const NEW_V4_PANE_GEOM_BLOCK = `  const rect = proj?.paneRect?.(d.paneId) ?? null;
  // Vela native paneRect mengembalikan { top, height } tanpa x/y/width; fallback mendukung keduanya
  const paneX = Number.isFinite(rect?.x) ? rect.x : 0;
  const paneW = Number.isFinite(rect?.width) ? rect.width : (Number.isFinite(proj?.width) ? proj.width : null);
  const paneY = Number.isFinite(rect?.top) ? rect.top : (Number.isFinite(rect?.y) ? rect.y : 0);
  const paneH = Number.isFinite(rect?.height) ? rect.height : (Number.isFinite(proj?.height) ? proj.height : null);
  switch (d.type) {
    case "text":
      return pts[0] ? { x: pts[0][0] + 2, top: pts[0][1] + 2, align: "left" } : null;
    case "hline":
    case "crossline": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "left");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const x = paneW !== null
        ? hAlign === "left" ? paneX + 10 : hAlign === "right" ? paneX + paneW - 10 : paneX + paneW / 2
        : pts[0][0] + 8;
      const y = pts[0][1];
      const top = vAlign === "center" ? y - totalH / 2 : vAlign === "bottom" ? y + 4 : y - 4 - totalH;
      return { x, top, align: hAlign, vAlign };
    }
    case "hray": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "left");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const leftX = paneW !== null ? Math.max(paneX + 10, pts[0][0] + 8) : pts[0][0] + 8;
      const rightX = paneW !== null ? Math.max(leftX, paneX + paneW - 10) : leftX;
      const x = hAlign === "left" ? leftX : hAlign === "right" ? rightX : (leftX + rightX) / 2;
      const y = pts[0][1];
      const top = vAlign === "center" ? y - totalH / 2 : vAlign === "bottom" ? y + 4 : y - 4 - totalH;
      return { x, top, align: hAlign, vAlign };
    }
    case "vline": {
      if (!pts[0]) return null;
      const hAlign = normalizeLabelHAlign(text.hAlign, "right");
      const vAlign = normalizeLabelVAlign(text.vAlign, "top");
      const px = pts[0][0];
      const x = hAlign === "left" ? px - 6 : hAlign === "right" ? px + 6 : px;
      const align = hAlign === "left" ? "right" : hAlign === "right" ? "left" : "center";
      const top = paneH !== null
        ? vAlign === "top" ? paneY + 10 : vAlign === "bottom" ? paneY + paneH - 10 - totalH : paneY + paneH / 2 - totalH / 2
        : pts[0][1] + 10;
      return { x, top, align, vAlign };
    }`;

const OLD_D_CALLSITE_FS = 'const fs = namedFontSize(d.text?.size ?? "normal");';
const NEW_D_CALLSITE_FS = 'const fs = resolveTextFontSize(d.text, "normal");';
const EXPECTED_D_CALLSITE_FS_COUNT = 2;

const OLD_V4_BOX_SIG = `function labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx) {
  const padX = 8;
  const padY = 6;
  const boxW = Math.max(0, maxX - minX);
  const boxH = Math.max(0, maxY - minY);
  const maxWidth = Math.max(0, boxW - padX * 2);
  const hAlign = normalizeLabelHAlign(text.hAlign, "center");
  const vAlign = normalizeLabelVAlign(text.vAlign, "center");`;

const NEW_V5_BOX_SIG = `function labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx, defaultVAlign = "center") {
  const padX = 8;
  const padY = 6;
  const boxW = Math.max(0, maxX - minX);
  const boxH = Math.max(0, maxY - minY);
  const maxWidth = Math.max(0, boxW - padX * 2);
  const hAlign = normalizeLabelHAlign(text.hAlign, "center");
  const vAlign = normalizeLabelVAlign(text.vAlign, defaultVAlign);`;

const OLD_V4_HRAY_BLOCK = `      const leftX = pts[0][0] + 8;
      const rightX = paneW !== null ? paneX + paneW - 10 : leftX;`;

const NEW_V5_HRAY_BLOCK = `      const leftX = paneW !== null ? Math.max(paneX + 10, pts[0][0] + 8) : pts[0][0] + 8;
      const rightX = paneW !== null ? Math.max(leftX, paneX + paneW - 10) : leftX;`;

const OLD_V4_MULTI_RET = `      return labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx);`;
const NEW_V5_MULTI_RET = `      return labelLayoutBox(minX, minY, maxX, maxY, text, lh, linesCount, ctx, d.type === "datepricerange" ? "top" : "center");`;

const OLD_V5_RESOLVE_FONT_SIZE = `function resolveTextFontSize(text, fallbackSize = "normal") {
  const raw = text?.fontSize;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(8, Math.min(48, Math.round(raw)));
  }
  return namedFontSize(text?.size ?? fallbackSize) || 14;
}`;

const NEW_V6_FONT_HELPERS = `function resolveThemeBaseFontSize(theme) {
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

// Jumlah callsite `resolveTextFontSize` yang diharapkan pasca-upgrade V6:
// - 3 normal: paintBubble, measureText, inlineEditorCss
// - 2 metric (text): paintPriceNote, paintPriceLabel
// - 2 metric (d.text): paintPosition, paintMeasureBox
const EXPECTED_NORMAL_CALLSITE_FS_V6_COUNT = 3;
const EXPECTED_METRIC_CALLSITE_FS_V6_COUNT = 2;
const EXPECTED_D_METRIC_CALLSITE_FS_V6_COUNT = 2;

const NEW_V6_NORMAL_TEXT_FS = 'const fs = resolveTextFontSize(text, "normal");';
const NEW_V6_METRIC_TEXT_FS = 'const fs = resolveTextFontSize(text, "metric", theme);';
const NEW_V6_METRIC_D_TEXT_FS = 'const fs = resolveTextFontSize(d.text, "metric", theme);';

const OLD_V5_PAINT_LABEL_FS = `  paintLabel(ctx, d, proj, theme) {
    const text = d.text;
    if (!text || !text.value || d.id === this.targets.mutedLabel) return;
    const fs = resolveTextFontSize(text);
    const lh = labelLineHeight(fs);
    ctx.save();
    ctx.font = \`\${text.bold ? "bold " : ""}\${text.italic ? "italic " : ""}\${fs}px \${theme.fontFamily}\`;
    const layout = labelLayout(d, proj, ctx);`;

const NEW_V6_PAINT_LABEL_FS = `  paintLabel(ctx, d, proj, theme) {
    const text = d.text;
    if (!text || !text.value || d.id === this.targets.mutedLabel) return;
    const fs = resolveLabelFontSize(d, text, theme);
    const lh = labelLineHeight(fs);
    ctx.save();
    ctx.font = \`\${text.bold ? "bold " : ""}\${text.italic ? "italic " : ""}\${fs}px \${theme.fontFamily}\`;
    const layout = labelLayout(d, proj, ctx, theme);`;

const OLD_V5_LABEL_LAYOUT_SIG = `function labelLayout(d, proj, ctx) {
  const text = d.text;
  if (!text) return null;
  const pts = d.handlePoints(proj);
  const rawLines = String(text.value ?? "").split("\\n");
  const linesCount = Math.max(1, rawLines.length);
  const lh = labelLineHeight(resolveTextFontSize(text));`;

const NEW_V6_LABEL_LAYOUT_SIG = `function labelLayout(d, proj, ctx, theme = null) {
  const text = d.text;
  if (!text) return null;
  const pts = d.handlePoints(proj);
  const rawLines = String(text.value ?? "").split("\\n");
  const linesCount = Math.max(1, rawLines.length);
  const lh = labelLineHeight(resolveLabelFontSize(d, text, theme));`;

const OLD_V5_POSITION_TEXT = `    const fs = resolveTextFontSize(d.text, "normal");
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
    if (d.showStopLabel) ctx.fillText(d.stopLabel(), cx, (ey + sy) / 2);`;

const NEW_V6_POSITION_TEXT = `    const fs = resolveTextFontSize(d.text, "metric", theme);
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
    if (d.showStopLabel && lossH >= minZoneH && w >= minZoneW) ctx.fillText(d.stopLabel(), cx, (ey + sy) / 2);`;

const OLD_V5_PRICE_TAG_FS = `    const priceStr = formatPriceTag(a.price);
    const text = d.text;
    const fs = resolveTextFontSize(text, "normal");`;

const NEW_V6_PRICE_TAG_FS = `    const priceStr = formatPriceTag(a.price);
    const text = d.text;
    const fs = resolveTextFontSize(text, "metric", theme);`;

const OLD_V5_FIB_NUM = 'const numFont = `${namedFontSize(d.numbersSize)}px ${theme.fontFamily}`;';
const NEW_V6_FIB_NUM = 'const numFont = `${resolveProportionalNamedFontSize(d.numbersSize, theme, "small")}px ${theme.fontFamily}`;';
const OLD_V5_FIB_LBL = 'const lblFont = `${namedFontSize(d.labelsSize)}px ${theme.fontFamily}`;';
const NEW_V6_FIB_LBL = 'const lblFont = `${resolveProportionalNamedFontSize(d.labelsSize, theme, "small")}px ${theme.fontFamily}`;';
const OLD_V5_RADIAL_FONT = 'const font = `${namedFontSize(d.numbersSize)}px ${theme.fontFamily}`;';
const NEW_V6_RADIAL_FONT = 'const font = `${resolveProportionalNamedFontSize(d.numbersSize, theme, "small")}px ${theme.fontFamily}`;';
const OLD_V5_MACH_FONT = 'const font = `${namedFontSize("small")}px ${theme.fontFamily}`;';
const NEW_V6_MACH_FONT = 'const font = `${resolveProportionalNamedFontSize("small", theme, "small")}px ${theme.fontFamily}`;';

const OLD_V5_REGRESSION_R2 = `    if (L.showR2) {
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
    }`;

const NEW_V6_REGRESSION_R2 = `    if (L.showR2) {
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
    }`;

const OLD_V5_MAGNIFIER_CHIP = `      const chipH = 17;
      const gap = 4;
      const pane = proj.paneRect?.(d.paneId);
      const paneBottom = pane ? pane.top + pane.height : proj.height;
      const below = y1 + gap + chipH <= paneBottom;
      const chipY = below ? y1 + gap : y1 - gap - chipH;
      ctx.save();
      ctx.font = \`10px \${theme.fontFamily}\`;`;

const NEW_V6_MAGNIFIER_CHIP = `      const fs = resolveCanvasMetricFontSize(theme, -2);
      const chipH = Math.max(17, Math.round(fs * 1.6));
      const gap = 4;
      const pane = proj.paneRect?.(d.paneId);
      const paneBottom = pane ? pane.top + pane.height : proj.height;
      const below = y1 + gap + chipH <= paneBottom;
      const chipY = below ? y1 + gap : y1 - gap - chipH;
      ctx.save();
      ctx.font = \`\${fs}px \${theme.fontFamily}\`;`;

const OLD_V5_MAGNIFIER_NOTICE = `    ctx.font = \`11px \${theme.fontFamily}\`;
    ctx.fillStyle = withAlpha(theme.textColor, 0.55);`;

const NEW_V6_MAGNIFIER_NOTICE = `    const fs = resolveCanvasMetricFontSize(theme, -1);
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;
    ctx.fillStyle = withAlpha(theme.textColor, 0.55);`;

const OLD_V5_PLACEMENT_HINT = `    ctx.font = \`11px \${theme.fontFamily}\`;
    const tw = ctx.measureText(text).width;
    const pillW = tw + 24;
    const pillH = 24;`;

const NEW_V6_PLACEMENT_HINT = `    const fs = resolveCanvasMetricFontSize(theme, -1);
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;
    const tw = ctx.measureText(text).width;
    const pillW = tw + 24;
    const pillH = Math.max(22, Math.round(fs * 2.1));`;

const OLD_V5_PATTERN_VERTEX = `    ctx.fillStyle = theme.textColor;
    ctx.font = \`bold 12px \${theme.fontFamily}\`;`;

const NEW_V6_PATTERN_VERTEX = `    ctx.fillStyle = theme.textColor;
    ctx.font = \`bold \${resolveCanvasMetricFontSize(theme, 0)}px \${theme.fontFamily}\`;`;

const OLD_V5_PATTERN_RATIO = `    if (d.legRatios()) {
      ctx.font = \`11px \${theme.fontFamily}\`;`;

const NEW_V6_PATTERN_RATIO = `    if (d.legRatios()) {
      ctx.font = \`\${resolveCanvasMetricFontSize(theme, -1)}px \${theme.fontFamily}\`;`;

const OLD_V5_PATTERN_NAME = `      ctx.font = \`bold 12px \${theme.fontFamily}\`;
      ctx.fillStyle = valid === false ? INVALID_FILL : VALID_FILL;
      ctx.textAlign = "center";
      ctx.textBaseline = above ? "bottom" : "top";
      ctx.fillText(\`\${name} \${valid ? "\\u2713" : "\\u2717"}\`, dPt[0], above ? dPt[1] - 22 : dPt[1] + 22);`;

const NEW_V6_PATTERN_NAME = `      const nameFs = resolveCanvasMetricFontSize(theme, 0);
      const nameOffset = Math.max(22, Math.round(nameFs * 1.85));
      ctx.font = \`bold \${nameFs}px \${theme.fontFamily}\`;
      ctx.fillStyle = valid === false ? INVALID_FILL : VALID_FILL;
      ctx.textAlign = "center";
      ctx.textBaseline = above ? "bottom" : "top";
      ctx.fillText(\`\${name} \${valid ? "\\u2713" : "\\u2717"}\`, dPt[0], above ? dPt[1] - nameOffset : dPt[1] + nameOffset);`;

const OLD_V5_INFO_LINE_CALL = '        this.paintInfoLine(ctx, d, proj);';
const NEW_V6_INFO_LINE_CALL = '        this.paintInfoLine(ctx, d, proj, theme);';
const OLD_V5_INFO_LINE_SIG = '  paintInfoLine(ctx, d, proj) {';
const NEW_V6_INFO_LINE_SIG = '  paintInfoLine(ctx, d, proj, theme) {';
const OLD_V5_INFO_LINE_FONT = `    ctx.font = "11px monospace";
    const bw = ctx.measureText(txt).width + 12;
    const bh = 18;`;
const NEW_V6_INFO_LINE_FONT = `    const fs = resolveCanvasMetricFontSize(theme, -1);
    const monoFamily = theme?.monoFontFamily || "monospace";
    ctx.font = \`\${fs}px \${monoFamily}\`;
    const bw = ctx.measureText(txt).width + 12;
    const bh = Math.max(18, Math.round(fs * 1.6));`;

const OLD_V5_TREND_ANGLE_FONT = `    ctx.fillStyle = color;
    ctx.font = \`11px \${theme.fontFamily}\`;`;
const NEW_V6_TREND_ANGLE_FONT = `    const fs = resolveCanvasMetricFontSize(theme, -1);
    ctx.fillStyle = color;
    ctx.font = \`\${fs}px \${theme.fontFamily}\`;`;

const OLD_V5_QUICK_MEASURE = `    ctx.font = \`12px \${theme.fontFamily}\`;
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
    lines.forEach((line, i) => ctx.fillText(line, midX, y + 8 + lh / 2 + i * lh));`;

const NEW_V6_QUICK_MEASURE = `    const fs = resolveCanvasMetricFontSize(theme, 0);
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
    lines.forEach((line, i) => ctx.fillText(line, midX, y + 4 + lh / 2 + i * lh));`;

/**
 * Mengganti snippet yang wajib muncul secara eksak sebanyak `expectedCount` kali.
 * @param {string} source
 * @param {string} oldSnippet
 * @param {string} newSnippet
 * @param {number} expectedCount
 * @param {string} label
 * @returns {string}
 */
function replaceExact(source, oldSnippet, newSnippet, expectedCount, label) {
  const found = countOccurrences(source, oldSnippet);
  if (found !== expectedCount) {
    throw new Error(`Anchor ${label} tidak sesuai: ditemukan ${found}, diharapkan ${expectedCount}.`);
  }
  return expectedCount === 1 ? source.replace(oldSnippet, newSnippet) : source.replaceAll(oldSnippet, newSnippet);
}

/**
 * Meningkatkan sumber yang sudah memiliki struktur V5 menjadi V6.
 * @param {string} source
 * @returns {string}
 */
function upgradeV5ToV6(source) {
  // applyVelaTextPatch sudah menaikkan marker V1..V4 ke V5 sebelum memanggil fungsi ini
  let out = source.replace(LEGACY_PATCH_MARKER_V5, PATCH_MARKER);

  out = replaceExact(out, OLD_V5_RESOLVE_FONT_SIZE, NEW_V6_FONT_HELPERS, 1, 'resolveTextFontSize-v5');
  out = replaceExact(out, OLD_V5_PAINT_LABEL_FS, NEW_V6_PAINT_LABEL_FS, 1, 'paintLabel-v5');
  out = replaceExact(out, OLD_V5_LABEL_LAYOUT_SIG, NEW_V6_LABEL_LAYOUT_SIG, 1, 'labelLayout-v5');
  out = replaceExact(out, OLD_V5_POSITION_TEXT, NEW_V6_POSITION_TEXT, 1, 'paintPosition-v5');
  out = replaceExact(out, NEW_D_CALLSITE_FS, NEW_V6_METRIC_D_TEXT_FS, 1, 'paintMeasureBox-v5');
  out = replaceExact(out, OLD_V5_PRICE_TAG_FS, NEW_V6_PRICE_TAG_FS, EXPECTED_METRIC_CALLSITE_FS_V6_COUNT, 'priceTag-v5');
  out = replaceExact(out, OLD_V5_FIB_NUM, NEW_V6_FIB_NUM, 1, 'paintFibRatios-num-v5');
  out = replaceExact(out, OLD_V5_FIB_LBL, NEW_V6_FIB_LBL, 1, 'paintFibRatios-lbl-v5');
  out = replaceExact(out, OLD_V5_RADIAL_FONT, NEW_V6_RADIAL_FONT, 1, 'paintRadialFib-v5');
  out = replaceExact(out, OLD_V5_MACH_FONT, NEW_V6_MACH_FONT, 1, 'paintMachFigure-v5');
  out = replaceExact(out, OLD_V5_REGRESSION_R2, NEW_V6_REGRESSION_R2, 1, 'paintRegressionChannel-v5');
  out = replaceExact(out, OLD_V5_MAGNIFIER_CHIP, NEW_V6_MAGNIFIER_CHIP, 1, 'paintMagnifier-chip-v5');
  out = replaceExact(out, OLD_V5_MAGNIFIER_NOTICE, NEW_V6_MAGNIFIER_NOTICE, 1, 'paintMagnifierNotice-v5');
  out = replaceExact(out, OLD_V5_PLACEMENT_HINT, NEW_V6_PLACEMENT_HINT, 1, 'paintPlacementHint-v5');
  out = replaceExact(out, OLD_V5_PATTERN_VERTEX, NEW_V6_PATTERN_VERTEX, 1, 'paintPattern-vertex-v5');
  out = replaceExact(out, OLD_V5_PATTERN_RATIO, NEW_V6_PATTERN_RATIO, 1, 'paintPattern-ratio-v5');
  out = replaceExact(out, OLD_V5_PATTERN_NAME, NEW_V6_PATTERN_NAME, 1, 'paintPattern-name-v5');
  out = replaceExact(out, OLD_V5_INFO_LINE_CALL, NEW_V6_INFO_LINE_CALL, 1, 'paintInfoLine-call-v5');
  out = replaceExact(out, OLD_V5_INFO_LINE_SIG, NEW_V6_INFO_LINE_SIG, 1, 'paintInfoLine-sig-v5');
  out = replaceExact(out, OLD_V5_INFO_LINE_FONT, NEW_V6_INFO_LINE_FONT, 1, 'paintInfoLine-font-v5');
  out = replaceExact(out, OLD_V5_TREND_ANGLE_FONT, NEW_V6_TREND_ANGLE_FONT, 1, 'paintTrendAngle-v5');
  out = replaceExact(out, OLD_V5_QUICK_MEASURE, NEW_V6_QUICK_MEASURE, 1, 'quickMeasure-v5');
  return out;
}

/**
 * Memeriksa apakah seluruh transformasi patch V6 sudah ada di dalam kode sumber chunk.
 * @param {string} source
 * @returns {{ ok: boolean; missing: string[] }}
 */
export function verifyVelaTextPatch(source) {
  const missing = [];
  if (!source.includes(PATCH_MARKER)) missing.push('marker');
  if (!source.includes('function resolveThemeBaseFontSize(')) missing.push('resolveThemeBaseFontSize');
  if (!source.includes('function resolveCanvasMetricFontSize(')) missing.push('resolveCanvasMetricFontSize');
  if (!source.includes('function resolveProportionalNamedFontSize(')) missing.push('resolveProportionalNamedFontSize');
  if (!source.includes('function resolveTextFontSize(text, fallbackSize = "normal", theme = null)')) missing.push('resolveTextFontSize');
  if (!source.includes('function resolveLabelFontSize(d, text, theme = null)')) missing.push('resolveLabelFontSize');
  if (!source.includes('function wrapTextLines(')) missing.push('wrapTextLines');
  if (!source.includes('function resolveTextBackgroundFill(')) missing.push('resolveTextBackgroundFill');
  if (countOccurrences(source, NEW_V6_NORMAL_TEXT_FS) !== EXPECTED_NORMAL_CALLSITE_FS_V6_COUNT) {
    missing.push('resolveTextFontSize-normal-callsites');
  }
  if (countOccurrences(source, NEW_V6_METRIC_TEXT_FS) !== EXPECTED_METRIC_CALLSITE_FS_V6_COUNT) {
    missing.push('resolveTextFontSize-metric-callsites');
  }
  if (countOccurrences(source, NEW_V6_METRIC_D_TEXT_FS) !== EXPECTED_D_METRIC_CALLSITE_FS_V6_COUNT) {
    missing.push('resolveTextFontSize-d-metric-callsites');
  }
  if (!source.includes('function labelLayout(d, proj, ctx, theme = null)')) missing.push('labelLayout');
  if (!source.includes('const layout = labelLayout(d, proj, ctx, theme);')) missing.push('paintLabel-layout-theme-v6');
  if (!source.includes('const fs = resolveLabelFontSize(d, text, theme);')) missing.push('paintLabel-metric-fs-v6');
  if (!source.includes('const lh = labelLineHeight(resolveLabelFontSize(d, text, theme));')) missing.push('labelLayout-metric-fs-v6');
  if (!source.includes(NEW_V3_HLINE_CASE)) missing.push('labelLayout-crossline');
  if (!source.includes(NEW_V3_MULTI_CASE)) missing.push('labelLayout-extended-types');
  if (!source.includes('const paneW = Number.isFinite(rect?.width)')) missing.push('labelLayout-pane-geometry-v4');
  if (!source.includes(NEW_V5_HRAY_BLOCK)) missing.push('labelLayout-hray-clamp-v5');
  if (!source.includes(NEW_V5_BOX_SIG)) missing.push('labelLayoutBox-default-valign-v5');
  if (!source.includes(NEW_MEASURE_BOX_CALL)) missing.push('measureBox-paintLabel');
  if (!source.includes('resolveTextBackgroundFill(text)')) missing.push('paintLabel-pill');
  if (!source.includes('if (bgFill) {') || source.includes('if (bgFill || (borderColor && borderWidth > 0)) {')) {
    missing.push('paintLabel-pill-guard-v2');
  }
  if (!source.includes('trawangan:edit-drawing-text')) missing.push('dblClick-hook');
  // Signature khusus sinkronisasi tipografi metrik kanvas V6
  if (!source.includes('const minZoneH = Math.round(subFs * 1.35) + 4;') || !source.includes('const minZoneW = 48;')) {
    missing.push('paintPosition-density-guard-v6');
  }
  if (countOccurrences(source, 'resolveProportionalNamedFontSize(d.numbersSize, theme, "small")') !== 2) {
    missing.push('fib-numbers-proportional-v6');
  }
  if (!source.includes(NEW_V6_FIB_LBL)) missing.push('fib-labels-proportional-v6');
  if (!source.includes(NEW_V6_MACH_FONT)) missing.push('mach-proportional-v6');
  if (!source.includes('const badgeH = Math.max(16, Math.round(fs * 1.45));')) missing.push('regressionChannel-badge-v6');
  if (!source.includes('const chipH = Math.max(17, Math.round(fs * 1.6));')) missing.push('magnifier-chip-v6');
  if (!source.includes('const pillH = Math.max(22, Math.round(fs * 2.1));')) missing.push('placementHint-pill-v6');
  if (countOccurrences(source, 'resolveCanvasMetricFontSize(theme, 0)') !== 3) missing.push('canvas-metric-delta0-v6');
  if (countOccurrences(source, 'resolveCanvasMetricFontSize(theme, -1)') !== 6) missing.push('canvas-metric-delta-neg1-v6');
  if (countOccurrences(source, 'resolveCanvasMetricFontSize(theme, -2)') !== 1) missing.push('canvas-metric-delta-neg2-v6');
  if (
    !source.includes(NEW_V6_INFO_LINE_CALL) ||
    !source.includes(NEW_V6_INFO_LINE_SIG) ||
    !source.includes('const monoFamily = theme?.monoFontFamily || "monospace";') ||
    !source.includes('const bh = Math.max(18, Math.round(fs * 1.6));')
  ) {
    missing.push('paintInfoLine-theme-mono-v6');
  }
  if (!source.includes('lines.forEach((line, i) => ctx.fillText(line, midX, y + 4 + lh / 2 + i * lh));')) {
    missing.push('quickMeasure-v6');
  }
  if (source.includes('ctx.font = "11px monospace";') || source.includes(OLD_D_CALLSITE_FS) || source.includes(NEW_D_CALLSITE_FS)) {
    missing.push('legacy-hardcoded-metric-font');
  }
  return { ok: missing.length === 0, missing };
}

/**
 * Menerapkan seluruh transformasi patch secara idempoten ke teks sumber `chunk-HMHA733L.js`,
 * termasuk upgrade aman dari marker V1/V2/V3/V4/V5 ke V6.
 * @param {string} source
 * @returns {{ content: string; alreadyPatched: boolean }}
 */
export function applyVelaTextPatch(source) {
  if (source.includes(PATCH_MARKER)) {
    const check = verifyVelaTextPatch(source);
    if (!check.ok) {
      throw new Error(`Patch marker ditemukan tetapi patch tidak lengkap: ${check.missing.join(', ')}`);
    }
    return { content: source, alreadyPatched: true };
  }

  // Upgrade in-place dari patch V1..V5 ke V6 tanpa harus mengembalikan file asli terlebih dahulu
  if (
    source.includes(LEGACY_PATCH_MARKER_V1) ||
    source.includes(LEGACY_PATCH_MARKER_V2) ||
    source.includes(LEGACY_PATCH_MARKER_V3) ||
    source.includes(LEGACY_PATCH_MARKER_V4) ||
    source.includes(LEGACY_PATCH_MARKER_V5)
  ) {
    let upgraded = source;
    if (!source.includes(LEGACY_PATCH_MARKER_V5)) {
      upgraded = upgraded
        .replace(LEGACY_PATCH_MARKER_V1, LEGACY_PATCH_MARKER_V5)
        .replace(LEGACY_PATCH_MARKER_V2, LEGACY_PATCH_MARKER_V5)
        .replace(LEGACY_PATCH_MARKER_V3, LEGACY_PATCH_MARKER_V5)
        .replace(LEGACY_PATCH_MARKER_V4, LEGACY_PATCH_MARKER_V5);
      if (upgraded.includes(OLD_V1_PILL_BLOCK)) {
        upgraded = upgraded.replace(OLD_V1_PILL_BLOCK, NEW_V2_PILL_BLOCK);
      }
      if (!upgraded.includes(NEW_V3_HLINE_CASE) && upgraded.includes(OLD_V2_HLINE_CASE)) {
        upgraded = upgraded.replace(OLD_V2_HLINE_CASE, NEW_V3_HLINE_CASE);
      }
      if (!upgraded.includes(NEW_V3_MULTI_CASE) && upgraded.includes(OLD_V2_MULTI_CASE)) {
        upgraded = upgraded.replace(OLD_V2_MULTI_CASE, NEW_V3_MULTI_CASE);
      }
      if (upgraded.includes(OLD_MEASURE_BOX_CALL)) {
        upgraded = upgraded.replace(OLD_MEASURE_BOX_CALL, NEW_MEASURE_BOX_CALL);
      }
      if (upgraded.includes(OLD_V3_PANE_GEOM_BLOCK)) {
        upgraded = upgraded.replace(OLD_V3_PANE_GEOM_BLOCK, NEW_V4_PANE_GEOM_BLOCK);
      }
      if (upgraded.includes(OLD_V4_BOX_SIG)) {
        upgraded = upgraded.replace(OLD_V4_BOX_SIG, NEW_V5_BOX_SIG);
      }
      if (upgraded.includes(OLD_V4_HRAY_BLOCK)) {
        upgraded = upgraded.replace(OLD_V4_HRAY_BLOCK, NEW_V5_HRAY_BLOCK);
      }
      if (!upgraded.includes(NEW_V5_MULTI_RET) && upgraded.includes(OLD_V4_MULTI_RET)) {
        const boxRetIdx = upgraded.indexOf('case "box":');
        const multiRetIdx = upgraded.indexOf(OLD_V4_MULTI_RET, boxRetIdx + 1);
        if (multiRetIdx !== -1) {
          const nextRetIdx = upgraded.indexOf(OLD_V4_MULTI_RET, multiRetIdx + 1);
          if (nextRetIdx !== -1) {
            upgraded =
              upgraded.slice(0, nextRetIdx) +
              NEW_V5_MULTI_RET +
              upgraded.slice(nextRetIdx + OLD_V4_MULTI_RET.length);
          }
        }
      }
      if (countOccurrences(upgraded, OLD_D_CALLSITE_FS) === EXPECTED_D_CALLSITE_FS_COUNT) {
        upgraded = upgraded.replaceAll(OLD_D_CALLSITE_FS, NEW_D_CALLSITE_FS);
      }
    }
    upgraded = upgradeV5ToV6(upgraded);
    const check = verifyVelaTextPatch(upgraded);
    if (!check.ok) {
      throw new Error(`Upgrade patch ke V6 gagal: ${check.missing.join(', ')}`);
    }
    return { content: upgraded, alreadyPatched: false };
  }

  let out = source;

  // 1. Tambah helper tepat di bawah namedFontSize
  if (countOccurrences(out, NAMED_FONT_SIZE_ANCHOR) !== 1) {
    throw new Error('Anchor namedFontSize tidak ditemukan secara unik di chunk Vela.');
  }
  out = out.replace(NAMED_FONT_SIZE_ANCHOR, HELPERS_ADDITION);

  // 2. Ganti pemanggilan namedFontSize di paintBubble, measureText, paintPriceNote, paintPriceLabel, inlineEditorCss
  const fsCallCount = countOccurrences(out, OLD_CALLSITE_FS);
  if (fsCallCount !== EXPECTED_CALLSITE_FS_COUNT) {
    throw new Error(`Jumlah callsite namedFontSize tidak sesuai: ditemukan ${fsCallCount}, diharapkan ${EXPECTED_CALLSITE_FS_COUNT}.`);
  }
  out = out.replaceAll(OLD_CALLSITE_FS, NEW_CALLSITE_FS);
  const dFsCallCount = countOccurrences(out, OLD_D_CALLSITE_FS);
  if (dFsCallCount !== EXPECTED_D_CALLSITE_FS_COUNT) {
    throw new Error(`Jumlah callsite namedFontSize(d.text) tidak sesuai: ditemukan ${dFsCallCount}, diharapkan ${EXPECTED_D_CALLSITE_FS_COUNT}.`);
  }
  out = out.replaceAll(OLD_D_CALLSITE_FS, NEW_D_CALLSITE_FS);

  // 3. Upgrade labelLayout
  if (countOccurrences(out, OLD_LABEL_LAYOUT) !== 1) {
    throw new Error('Anchor labelLayout tidak ditemukan secara unik di chunk Vela.');
  }
  out = out.replace(OLD_LABEL_LAYOUT, NEW_LABEL_LAYOUT);

  // 4. Upgrade paintLabel
  if (countOccurrences(out, OLD_PAINT_LABEL) !== 1) {
    throw new Error('Anchor paintLabel tidak ditemukan secara unik di chunk Vela.');
  }
  out = out.replace(OLD_PAINT_LABEL, NEW_PAINT_LABEL);

  // 5. Hook dblClick di UserDrawingController
  if (countOccurrences(out, OLD_DBL_CLICK) !== 1) {
    throw new Error('Anchor UserDrawingController.dblClick tidak ditemukan secara unik di chunk Vela.');
  }
  out = out.replace(OLD_DBL_CLICK, NEW_DBL_CLICK);

  // 6. Pastikan MeasureBox (datepricerange) ikut memanggil paintLabel
  if (countOccurrences(out, OLD_MEASURE_BOX_CALL) !== 1) {
    throw new Error('Anchor MeasureBox di DrawingSceneRenderer tidak ditemukan secara unik di chunk Vela.');
  }
  out = out.replace(OLD_MEASURE_BOX_CALL, NEW_MEASURE_BOX_CALL);

  // 7. Terapkan transformasi sinkronisasi tipografi metrik kanvas V6
  out = upgradeV5ToV6(out);

  const check = verifyVelaTextPatch(out);
  if (!check.ok) {
    throw new Error(`Verifikasi internal pasca-patch gagal: ${check.missing.join(', ')}`);
  }
  return { content: out, alreadyPatched: false };
}

/**
 * Mengurai argumen baris perintah.
 * @param {string[]} argv
 * @returns {{ verify: boolean; strict: boolean; target: string | null }}
 */
function parseCliArgs(argv) {
  let verify = false;
  let strict = false;
  let target = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--verify') verify = true;
    else if (arg === '--strict') strict = true;
    else if (arg === '--target') {
      if (!argv[i + 1]) throw new Error('Flag --target membutuhkan path file.');
      target = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--target=')) {
      target = arg.slice('--target='.length);
    }
  }
  return { verify, strict, target };
}

/**
 * Menghapus cache pre-bundle Vite jika ada agar chunk Vela hasil patch ikut terbaca di dev server.
 * Memeriksa kode runtime (bukan komentar marker yang dihapus esbuild) dan menurunkan lokasi
 * `node_modules/.vite` dari `pkgPath` agar aman dipanggil dari direktori kerja mana pun.
 * @param {boolean} force
 * @param {string} pkgPath
 */
function invalidateViteCacheIfNeeded(force, pkgPath) {
  const nodeModulesDir = path.resolve(path.dirname(pkgPath), '..', '..');
  const viteCacheDir = path.join(nodeModulesDir, '.vite');
  if (!fs.existsSync(viteCacheDir)) return;
  if (!force) {
    const depsDir = path.join(viteCacheDir, 'deps');
    if (!fs.existsSync(depsDir)) return;
    const jsChunks = fs
      .readdirSync(depsDir)
      .filter((name) => name.endsWith('.js'));
    const hasStaleChunk = jsChunks.some((name) => {
      const content = fs.readFileSync(path.join(depsDir, name), 'utf8');
      if (!content.includes('function labelLayout(')) return false;
      return (
        !content.includes('defaultVAlign = "center"') ||
        !content.includes('const paneW =') ||
        !content.includes('function resolveThemeBaseFontSize(') ||
        !content.includes('function resolveCanvasMetricFontSize(') ||
        !content.includes('function resolveProportionalNamedFontSize(') ||
        !content.includes('function resolveLabelFontSize(') ||
        !content.includes('theme?.monoFontFamily')
      );
    });
    if (!hasStaleChunk) return;
  }
  fs.rmSync(viteCacheDir, { recursive: true, force: true });
  console.log('[vela-patch] Cache Vite (node_modules/.vite) dibersihkan.');
}

/**
 * Menjalankan CLI patch/verifikasi terhadap paket `@luxalgo/vela`.
 */
export function runCli(argv = process.argv.slice(2), env = process.env) {
  const { verify, strict, target } = parseCliArgs(argv);
  const chunkPath = path.resolve(target || env.VELA_CHUNK_PATH || DEFAULT_CHUNK_REL);
  const pkgPath = path.resolve(env.VELA_PKG_PATH || DEFAULT_PKG_REL);

  if (!fs.existsSync(pkgPath)) {
    const msg = `[vela-patch] package.json @luxalgo/vela tidak ditemukan di ${pkgPath} (diharapkan versi ${EXPECTED_VELA_VERSION}).`;
    if (strict) {
      console.error(msg);
      return 1;
    }
    console.warn(msg);
    return 0;
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  if (pkg.version !== EXPECTED_VELA_VERSION) {
    const msg = `[vela-patch] Versi @luxalgo/vela tidak cocok: ditemukan "${pkg.version}", diharapkan "${EXPECTED_VELA_VERSION}". Perbarui scripts/patch-vela-drawing-text.mjs sebelum melanjutkan.`;
    if (strict) {
      console.error(msg);
      return 1;
    }
    console.warn(msg);
    return 0;
  }

  if (!fs.existsSync(chunkPath)) {
    const msg = `[vela-patch] File target tidak ditemukan: ${chunkPath}`;
    if (strict) {
      console.error(msg);
      return 1;
    }
    console.warn(msg);
    return 0;
  }

  const source = fs.readFileSync(chunkPath, 'utf8');

  if (verify) {
    const check = verifyVelaTextPatch(source);
    if (!check.ok) {
      console.error(`[vela-patch] Verifikasi gagal pada ${chunkPath}. Bagian hilang: ${check.missing.join(', ')}`);
      return 1;
    }
    console.log(`[vela-patch] OK: seluruh patch teks @luxalgo/vela@${EXPECTED_VELA_VERSION} terverifikasi.`);
    return 0;
  }

  try {
    const isDefaultTarget = !target && !env.VELA_CHUNK_PATH;
    const { content, alreadyPatched } = applyVelaTextPatch(source);
    if (alreadyPatched) {
      if (isDefaultTarget) invalidateViteCacheIfNeeded(false, pkgPath);
      console.log(`[vela-patch] Sudah terpasang pada ${chunkPath} (idempoten).`);
      return 0;
    }
    fs.writeFileSync(chunkPath, content, 'utf8');
    console.log(`[vela-patch] Berhasil menerapkan patch teks ke ${chunkPath}.`);
    if (isDefaultTarget) invalidateViteCacheIfNeeded(true, pkgPath);
    return 0;
  } catch (err) {
    console.error(`[vela-patch] Gagal menerapkan patch: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}

const isDirectExecution = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirectExecution) {
  process.exitCode = runCli();
}
