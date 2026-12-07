/**
 * Helper Murni untuk Pre-Setup Proteksi Native EA MT5 (Auto-BEP, Trailing Mode R/Points, & Preview Chart)
 */

import type { BrokerProtectionRule } from './brokerBridgeService';
import type { PartialTriggerMode } from '../types/market';

export interface ProtectionValidationInput {
  bepEnabled: boolean;
  bepMode: PartialTriggerMode;
  bepTriggerR?: number;
  bepTriggerPrice?: number;
  trailEnabled: boolean;
  trailDistMode: 'r' | 'pts';
  trailDistR?: number;
  trailDistPts?: number;
  trailActMode: 'r' | 'pts';
  trailActR?: number;
  trailActPts?: number;
  partialEnabled?: boolean;
  partialMode?: PartialTriggerMode;
  partialR?: number;
  entryPrice?: number | null;
  stopLoss?: number | null;
}

export interface ProtectionValidationResult {
  valid: boolean;
  usesRMode: boolean;
  reason?: string;
}

/**
 * Memvalidasi apakah aturan berbasis R-Multiple memiliki acuan Stop Loss yang sah.
 */
export function validateProtectionRuleRMode(
  input: ProtectionValidationInput
): ProtectionValidationResult {
  const usesBepR = input.bepEnabled && input.bepMode === 'r';
  const usesTrailDistR = input.trailEnabled && input.trailDistMode === 'r';
  const usesTrailActR =
    input.trailEnabled && input.trailActMode === 'r' && (input.trailActR ?? 0) > 0;
  const usesPartialR = Boolean(input.partialEnabled && input.partialMode === 'r');
  const usesRMode = usesBepR || usesTrailDistR || usesTrailActR || usesPartialR;

  if (!usesRMode) {
    return { valid: true, usesRMode: false };
  }

  const sl = input.stopLoss ?? 0;
  if (!Number.isFinite(sl) || sl <= 0) {
    return {
      valid: false,
      usesRMode: true,
      reason: 'Stop Loss wajib diisi untuk menghitung 1R pada mode R-Multiple.',
    };
  }

  const entry = input.entryPrice ?? 0;
  if (Number.isFinite(entry) && entry > 0 && Math.abs(entry - sl) <= 1e-9) {
    return {
      valid: false,
      usesRMode: true,
      reason: 'Jarak Entry dan Stop Loss harus lebih besar dari 0 untuk mode R-Multiple.',
    };
  }

  return { valid: true, usesRMode: true };
}

export interface ProtectionPreviewInput {
  side: 'BUY' | 'SELL' | 'LONG' | 'SHORT';
  entryPrice?: number | null;
  stopLoss?: number | null;
  point?: number | null;
  digits?: number | null;
  bepEnabled: boolean;
  bepMode: PartialTriggerMode;
  bepTriggerR?: number;
  bepTriggerPrice?: number;
  bepOffsetPts?: number;
  trailEnabled: boolean;
  trailDistMode: 'r' | 'pts';
  trailDistR?: number;
  trailDistPts?: number;
  trailActMode: 'r' | 'pts';
  trailActR?: number;
  trailActPts?: number;
  partialEnabled?: boolean;
  partialMode?: PartialTriggerMode;
  partialR?: number;
  partialPrice?: number;
}

export interface ProtectionPreviewResult {
  oneR: number | null;
  bepTriggerPrice: number | null;
  bepSlPrice: number | null;
  trailActPrice: number | null;
  trailDistPtsApprox: number | null;
  trailActPtsApprox: number | null;
  trailInitialSlAtAct: number | null;
  partialTriggerPrice: number | null;
}

function roundPx(val: number, digits: number): number {
  const safeDigits = Math.min(8, Math.max(0, Math.trunc(digits)));
  return Number(val.toFixed(safeDigits));
}

/**
 * Menghitung preview harga trigger Auto-BEP & Trailing Stop (mode R maupun Points).
 */
export function computeProtectionPreview(
  input: ProtectionPreviewInput
): ProtectionPreviewResult {
  const entry = input.entryPrice ?? 0;
  const sl = input.stopLoss ?? 0;
  const point = input.point && input.point > 0 ? input.point : 0;
  const digits = input.digits ?? 5;
  const isBuy = input.side === 'BUY' || input.side === 'LONG';
  const dir = isBuy ? 1 : -1;

  const hasValidEntry = Number.isFinite(entry) && entry > 0;
  const oneR =
    hasValidEntry && Number.isFinite(sl) && sl > 0 && Math.abs(entry - sl) > 1e-9
      ? Math.abs(entry - sl)
      : null;

  let bepTriggerPrice: number | null = null;
  let bepSlPrice: number | null = null;
  if (input.bepEnabled && hasValidEntry) {
    const offPts = input.bepOffsetPts ?? 0;
    const offPx = point > 0 ? offPts * point : 0;
    bepSlPrice = roundPx(entry + dir * offPx, digits);

    if (input.bepMode === 'price' && (input.bepTriggerPrice ?? 0) > 0) {
      bepTriggerPrice = roundPx(input.bepTriggerPrice!, digits);
    } else if (input.bepMode === 'r' && oneR !== null && (input.bepTriggerR ?? 0) > 0) {
      bepTriggerPrice = roundPx(entry + dir * oneR * input.bepTriggerR!, digits);
    }
  }

  let trailDistPrice: number | null = null;
  let trailDistPtsApprox: number | null = null;
  if (input.trailEnabled) {
    if (input.trailDistMode === 'r' && oneR !== null && (input.trailDistR ?? 0) > 0) {
      trailDistPrice = oneR * input.trailDistR!;
      if (point > 0) trailDistPtsApprox = Math.round(trailDistPrice / point);
    } else if (input.trailDistMode === 'pts' && (input.trailDistPts ?? 0) > 0) {
      trailDistPtsApprox = Math.round(input.trailDistPts!);
      if (point > 0) trailDistPrice = input.trailDistPts! * point;
    }
  }

  let trailActDistPrice: number | null = null;
  let trailActPtsApprox: number | null = null;
  if (input.trailEnabled) {
    if (input.trailActMode === 'r' && oneR !== null && (input.trailActR ?? 0) > 0) {
      trailActDistPrice = oneR * input.trailActR!;
      if (point > 0) trailActPtsApprox = Math.round(trailActDistPrice / point);
    } else if (input.trailActMode === 'pts' && (input.trailActPts ?? 0) > 0) {
      trailActPtsApprox = Math.round(input.trailActPts!);
      if (point > 0) trailActDistPrice = input.trailActPts! * point;
    } else if (trailDistPrice !== null) {
      // Aktivasi 0 berarti aktif begitu profit mencapai jarak trail
      trailActDistPrice = trailDistPrice;
      trailActPtsApprox = trailDistPtsApprox;
    }
  }

  const trailActPrice =
    hasValidEntry && trailActDistPrice !== null && trailActDistPrice > 0
      ? roundPx(entry + dir * trailActDistPrice, digits)
      : null;

  const trailInitialSlAtAct =
    trailActPrice !== null && trailDistPrice !== null
      ? roundPx(trailActPrice - dir * trailDistPrice, digits)
      : null;

  let partialTriggerPrice: number | null = null;
  if (input.partialEnabled && hasValidEntry) {
    if (input.partialMode === 'price' && (input.partialPrice ?? 0) > 0) {
      partialTriggerPrice = roundPx(input.partialPrice!, digits);
    } else if (input.partialMode !== 'price' && oneR !== null && (input.partialR ?? 0) > 0) {
      partialTriggerPrice = roundPx(entry + dir * oneR * input.partialR!, digits);
    }
  }

  return {
    oneR,
    bepTriggerPrice,
    bepSlPrice,
    trailActPrice,
    trailDistPtsApprox,
    trailActPtsApprox,
    trailInitialSlAtAct,
    partialTriggerPrice,
  };
}

export interface ProtectionSummarySource {
  bepEnabled: boolean;
  bepMode?: PartialTriggerMode;
  bepTriggerR?: number;
  bepTriggerPrice?: number;
  trailEnabled: boolean;
  trailDistMode?: 'r' | 'pts';
  trailDistR?: number;
  trailDistPts?: number;
  trailActMode?: 'r' | 'pts';
  trailActR?: number;
  trailActPts?: number;
  partialEnabled?: boolean;
  partialMode?: PartialTriggerMode;
  partialR?: number;
  partialPrice?: number;
  partialPct?: number;
}

/**
 * Menormalkan rule persisten EA atau draft UI menjadi satu struktur ringkas untuk diformat.
 */
function normalizeSummarySource(
  source: BrokerProtectionRule | ProtectionSummarySource
): ProtectionSummarySource {
  if (!('bep_enabled' in source)) return source;
  return {
    bepEnabled: source.bep_enabled,
    bepMode: source.bep_trigger_price > 0 ? 'price' : 'r',
    bepTriggerR: source.bep_trigger_r,
    bepTriggerPrice: source.bep_trigger_price,
    trailEnabled: source.trail_enabled,
    trailDistMode: source.trail_dist_r > 0 ? 'r' : 'pts',
    trailDistR: source.trail_dist_r,
    trailDistPts: source.trail_dist_pts,
    trailActMode: source.trail_act_r > 0 ? 'r' : 'pts',
    trailActR: source.trail_act_r,
    trailActPts: source.trail_act_pts,
    partialEnabled: source.partial_enabled,
    partialMode: source.partial_price > 0 ? 'price' : 'r',
    partialR: source.partial_r,
    partialPrice: source.partial_price,
    partialPct: source.partial_pct,
  };
}

/**
 * Menghasilkan label ringkas status proteksi untuk header kartu & pill chart.
 */
export function formatProtectionSummaryBadge(
  source: BrokerProtectionRule | ProtectionSummarySource
): string {
  const s = normalizeSummarySource(source);
  const parts: string[] = [];

  if (s.bepEnabled) {
    if (s.bepMode === 'price' && (s.bepTriggerPrice ?? 0) > 0) {
      parts.push(`BEP @${s.bepTriggerPrice}`);
    } else {
      parts.push(`BEP ${s.bepTriggerR || 1}R`);
    }
  }
  if (s.trailEnabled) {
    const actStr =
      s.trailActMode === 'r' && (s.trailActR ?? 0) > 0
        ? `${s.trailActR}R`
        : (s.trailActPts ?? 0) > 0
          ? `${s.trailActPts}pt`
          : 'auto';
    const distStr =
      s.trailDistMode === 'r' && (s.trailDistR ?? 0) > 0
        ? `${s.trailDistR}R`
        : `${s.trailDistPts ?? 300}pt`;
    parts.push(`TR ${actStr}/${distStr}`);
  }
  if (s.partialEnabled) {
    const pct = s.partialPct ?? 50;
    if (s.partialMode !== 'price' && (s.partialR ?? 0) > 0) {
      parts.push(`PT ${pct}%@${s.partialR}R`);
    } else {
      parts.push(`PT ${pct}%`);
    }
  }

  return parts.length > 0 ? parts.join(' · ') : 'Nonaktif';
}

export interface ProtectionReferenceLine {
  kind: 'bep' | 'trail';
  label: string;
  price: number;
}

/**
 * Menghasilkan daftar garis referensi trigger BEP/Trailing untuk ditampilkan sementara saat hover atau edit draft.
 */
export function getProtectionReferenceLinesFromRule(params: {
  rule: BrokerProtectionRule;
  side: 'BUY' | 'SELL' | 'LONG' | 'SHORT';
  entryPrice: number;
  stopLoss?: number | null;
  point?: number | null;
  digits?: number | null;
}): ProtectionReferenceLine[] {
  const { rule, side, entryPrice, stopLoss, point, digits } = params;
  const effSl =
    stopLoss && stopLoss > 0
      ? stopLoss
      : rule.initial_risk_price > 0
        ? side === 'BUY' || side === 'LONG'
          ? entryPrice - rule.initial_risk_price
          : entryPrice + rule.initial_risk_price
        : null;

  const preview = computeProtectionPreview({
    side,
    entryPrice,
    stopLoss: effSl,
    point,
    digits,
    bepEnabled: rule.bep_enabled && !rule.bep_done,
    bepMode: rule.bep_trigger_price > 0 ? 'price' : 'r',
    bepTriggerR: rule.bep_trigger_r,
    bepTriggerPrice: rule.bep_trigger_price,
    bepOffsetPts: rule.bep_offset_pts,
    trailEnabled: rule.trail_enabled,
    trailDistMode: rule.trail_dist_r > 0 ? 'r' : 'pts',
    trailDistR: rule.trail_dist_r,
    trailDistPts: rule.trail_dist_pts,
    trailActMode: rule.trail_act_r > 0 ? 'r' : 'pts',
    trailActR: rule.trail_act_r,
    trailActPts: rule.trail_act_pts,
  });

  const lines: ProtectionReferenceLine[] = [];
  if (preview.bepTriggerPrice && preview.bepTriggerPrice > 0) {
    lines.push({
      kind: 'bep',
      label: rule.bep_trigger_price > 0 ? 'BEP Trigger' : `BEP ${rule.bep_trigger_r}R`,
      price: preview.bepTriggerPrice,
    });
  }
  if (preview.trailActPrice && preview.trailActPrice > 0) {
    lines.push({
      kind: 'trail',
      label: rule.trail_act_r > 0 ? `Trail ${rule.trail_act_r}R` : 'Trail Start',
      price: preview.trailActPrice,
    });
  }
  return lines;
}

/**
 * Menghitung harga trigger Auto Partial TP1 dari rule proteksi aktif (baik mode harga maupun mode R).
 */
export function resolvePartialRuleTriggerPrice(
  rule: BrokerProtectionRule | undefined | null,
  ctx: {
    side: 'BUY' | 'SELL' | 'LONG' | 'SHORT';
    entryPrice: number;
    stopLoss?: number | null;
  }
): number | null {
  if (!rule || !rule.partial_enabled || rule.partial_done) return null;
  if (rule.partial_price > 0) return rule.partial_price;
  if (rule.partial_r > 0 && Number.isFinite(ctx.entryPrice) && ctx.entryPrice > 0) {
    const risk =
      rule.initial_risk_price > 0
        ? rule.initial_risk_price
        : ctx.stopLoss && ctx.stopLoss > 0
          ? Math.abs(ctx.entryPrice - ctx.stopLoss)
          : 0;
    if (risk > 1e-9) {
      const isBuy = ctx.side === 'BUY' || ctx.side === 'LONG';
      return isBuy ? ctx.entryPrice + risk * rule.partial_r : ctx.entryPrice - risk * rule.partial_r;
    }
  }
  return null;
}
