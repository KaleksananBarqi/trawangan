/**
 * Modul Murni ProtectionDraft: Single Source of Truth Form Proteksi Native EA MT5
 *
 * Menyatukan inisialisasi default pre-setup & modal edit, validasi R-multiple,
 * pratinjau level BEP/Trailing, ringkasan badge, serta serialisasi payload IPC
 * agar nilai default dan validasi identik di OrderExecutionTab maupun BrokerProtectionModal.
 */

import type { BrokerDefaultProtectionPreset, PartialTriggerMode } from '../types/market';
import {
  DEFAULT_BROKER_PROTECTION_PRESET,
  resolveBrokerDefaultProtection,
} from '../constants/defaults';
import {
  parseManualNumericInput,
  type BrokerProtectionRule,
  type SetMt5ProtectionInput,
} from './brokerBridgeService';
import {
  computeProtectionPreview,
  formatProtectionSummaryBadge,
  validateProtectionRuleRMode,
  type ProtectionPreviewResult,
  type ProtectionValidationResult,
} from './brokerProtectionHelper';

export interface ProtectionDraftState {
  bepEnabled: boolean;
  bepMode: PartialTriggerMode;
  bepTriggerR: string;
  bepTriggerPrice: string;
  bepOffsetPts: string;
  trailEnabled: boolean;
  trailDistMode: 'r' | 'pts';
  trailDistR: string;
  trailDistPts: string;
  trailStepPts: string;
  trailActMode: 'r' | 'pts';
  trailActR: string;
  trailActPts: string;
  partialEnabled: boolean;
  partialMode: PartialTriggerMode;
  partialR: string;
  partialPrice: string;
  partialPct: string;
  bepAfterPartial: boolean;
}

export function createProtectionDraftFromPreset(
  preset?: Partial<BrokerDefaultProtectionPreset> | null,
  options?: { autoApply?: boolean }
): ProtectionDraftState {
  const p = resolveBrokerDefaultProtection(preset ?? DEFAULT_BROKER_PROTECTION_PRESET);
  const autoApply = options?.autoApply ?? true;
  return {
    bepEnabled: autoApply ? p.bepEnabled : false,
    bepMode: p.bepMode === 'price' ? 'price' : 'r',
    bepTriggerR: String(p.bepTriggerR),
    bepTriggerPrice: '',
    bepOffsetPts: String(p.bepOffsetPts),
    trailEnabled: autoApply ? p.trailEnabled : false,
    trailDistMode: p.trailDistMode,
    trailDistR: String(p.trailDistR),
    trailDistPts: String(p.trailDistPts),
    trailStepPts: String(p.trailStepPts),
    trailActMode: p.trailActMode,
    trailActR: String(p.trailActR),
    trailActPts: String(p.trailActPts),
    partialEnabled: autoApply ? p.partialEnabled : false,
    partialMode: p.partialMode === 'price' ? 'price' : 'r',
    partialR: String(p.partialR ?? 1),
    partialPrice: '',
    partialPct: String(p.partialPct),
    bepAfterPartial: p.bepAfterPartial,
  };
}

export function createProtectionDraftFromRule(
  rule: BrokerProtectionRule,
  fallbackPreset?: Partial<BrokerDefaultProtectionPreset> | null
): ProtectionDraftState {
  const p = resolveBrokerDefaultProtection(fallbackPreset ?? DEFAULT_BROKER_PROTECTION_PRESET);
  const hasExistingDistR = rule.trail_dist_r > 0;
  const hasExistingDistPts = rule.trail_dist_pts > 0;
  const hasExistingActR = rule.trail_act_r > 0;
  const hasExistingActPts = rule.trail_act_pts > 0;

  return {
    bepEnabled: rule.bep_enabled,
    bepMode: rule.bep_trigger_price > 0 ? 'price' : 'r',
    bepTriggerR: String(rule.bep_trigger_r > 0 ? rule.bep_trigger_r : p.bepTriggerR),
    bepTriggerPrice: rule.bep_trigger_price > 0 ? String(rule.bep_trigger_price) : '',
    bepOffsetPts: String(Number.isFinite(rule.bep_offset_pts) ? rule.bep_offset_pts : p.bepOffsetPts),
    trailEnabled: rule.trail_enabled,
    trailDistMode: hasExistingDistR || !hasExistingDistPts ? 'r' : 'pts',
    trailDistR: String(rule.trail_dist_r > 0 ? rule.trail_dist_r : p.trailDistR),
    trailDistPts: String(rule.trail_dist_pts > 0 ? rule.trail_dist_pts : p.trailDistPts),
    trailStepPts: String(rule.trail_step_pts > 0 ? rule.trail_step_pts : p.trailStepPts),
    trailActMode: hasExistingActR || !hasExistingActPts ? 'r' : 'pts',
    trailActR: String(rule.trail_act_r > 0 ? rule.trail_act_r : p.trailActR),
    trailActPts: String(Number.isFinite(rule.trail_act_pts) ? rule.trail_act_pts : p.trailActPts),
    partialEnabled: rule.partial_enabled,
    partialMode: rule.partial_price > 0 ? 'price' : 'r',
    partialR: String(rule.partial_r > 0 ? rule.partial_r : (p.partialR ?? 1)),
    partialPrice: rule.partial_price > 0 ? String(rule.partial_price) : '',
    partialPct: String(rule.partial_pct > 0 ? rule.partial_pct : p.partialPct),
    bepAfterPartial: rule.bep_after_partial,
  };
}

export function hasActiveProtectionDraft(draft: ProtectionDraftState): boolean {
  return Boolean(draft.bepEnabled || draft.trailEnabled || draft.partialEnabled);
}

export function toBrokerDefaultProtectionPreset(
  draft: ProtectionDraftState,
  fallbackPreset?: Partial<BrokerDefaultProtectionPreset> | null
): BrokerDefaultProtectionPreset {
  const fb = resolveBrokerDefaultProtection(fallbackPreset ?? DEFAULT_BROKER_PROTECTION_PRESET);
  return resolveBrokerDefaultProtection({
    bepEnabled: draft.bepEnabled,
    bepMode: draft.bepMode,
    bepTriggerR: parseManualNumericInput(draft.bepTriggerR) ?? fb.bepTriggerR,
    bepOffsetPts: parseManualNumericInput(draft.bepOffsetPts) ?? fb.bepOffsetPts,
    trailEnabled: draft.trailEnabled,
    trailDistMode: draft.trailDistMode,
    trailDistR: parseManualNumericInput(draft.trailDistR) ?? fb.trailDistR,
    trailDistPts: parseManualNumericInput(draft.trailDistPts) ?? fb.trailDistPts,
    trailStepPts: parseManualNumericInput(draft.trailStepPts) ?? fb.trailStepPts,
    trailActMode: draft.trailActMode,
    trailActR: parseManualNumericInput(draft.trailActR) ?? fb.trailActR,
    trailActPts: parseManualNumericInput(draft.trailActPts) ?? fb.trailActPts,
    partialEnabled: draft.partialEnabled,
    partialMode: draft.partialMode,
    partialR: parseManualNumericInput(draft.partialR) ?? fb.partialR,
    partialPct: parseManualNumericInput(draft.partialPct) ?? fb.partialPct,
    bepAfterPartial: draft.bepAfterPartial,
  });
}

export function validateProtectionDraft(
  draft: ProtectionDraftState,
  ctx: { entryPrice?: number | null; stopLoss?: number | null }
): ProtectionValidationResult {
  return validateProtectionRuleRMode({
    bepEnabled: draft.bepEnabled,
    bepMode: draft.bepMode,
    bepTriggerR: parseManualNumericInput(draft.bepTriggerR),
    bepTriggerPrice: parseManualNumericInput(draft.bepTriggerPrice),
    trailEnabled: draft.trailEnabled,
    trailDistMode: draft.trailDistMode,
    trailDistR: parseManualNumericInput(draft.trailDistR),
    trailDistPts: parseManualNumericInput(draft.trailDistPts),
    trailActMode: draft.trailActMode,
    trailActR: parseManualNumericInput(draft.trailActR),
    trailActPts: parseManualNumericInput(draft.trailActPts),
    partialEnabled: draft.partialEnabled,
    partialMode: draft.partialMode,
    partialR: parseManualNumericInput(draft.partialR),
    entryPrice: ctx.entryPrice,
    stopLoss: ctx.stopLoss,
  });
}

export function previewProtectionDraft(
  draft: ProtectionDraftState,
  ctx: {
    side: 'BUY' | 'SELL' | 'LONG' | 'SHORT';
    entryPrice?: number | null;
    stopLoss?: number | null;
    point?: number | null;
    digits?: number | null;
  }
): ProtectionPreviewResult {
  return computeProtectionPreview({
    side: ctx.side,
    entryPrice: ctx.entryPrice,
    stopLoss: ctx.stopLoss,
    point: ctx.point,
    digits: ctx.digits,
    bepEnabled: draft.bepEnabled,
    bepMode: draft.bepMode,
    bepTriggerR: parseManualNumericInput(draft.bepTriggerR),
    bepTriggerPrice: parseManualNumericInput(draft.bepTriggerPrice),
    bepOffsetPts: parseManualNumericInput(draft.bepOffsetPts),
    trailEnabled: draft.trailEnabled,
    trailDistMode: draft.trailDistMode,
    trailDistR: parseManualNumericInput(draft.trailDistR),
    trailDistPts: parseManualNumericInput(draft.trailDistPts),
    trailActMode: draft.trailActMode,
    trailActR: parseManualNumericInput(draft.trailActR),
    trailActPts: parseManualNumericInput(draft.trailActPts),
    partialEnabled: draft.partialEnabled,
    partialMode: draft.partialMode,
    partialR: parseManualNumericInput(draft.partialR),
    partialPrice: parseManualNumericInput(draft.partialPrice),
  });
}

export function formatProtectionDraftSummary(
  draft: ProtectionDraftState,
  fallbackPreset?: Partial<BrokerDefaultProtectionPreset> | null
): string {
  const fb = resolveBrokerDefaultProtection(fallbackPreset ?? DEFAULT_BROKER_PROTECTION_PRESET);
  return formatProtectionSummaryBadge({
    bepEnabled: draft.bepEnabled,
    bepMode: draft.bepMode,
    bepTriggerR: parseManualNumericInput(draft.bepTriggerR) ?? fb.bepTriggerR,
    bepTriggerPrice: parseManualNumericInput(draft.bepTriggerPrice),
    trailEnabled: draft.trailEnabled,
    trailDistMode: draft.trailDistMode,
    trailDistR: parseManualNumericInput(draft.trailDistR) ?? fb.trailDistR,
    trailDistPts: parseManualNumericInput(draft.trailDistPts) ?? fb.trailDistPts,
    trailActMode: draft.trailActMode,
    trailActR: parseManualNumericInput(draft.trailActR) ?? 0,
    trailActPts: parseManualNumericInput(draft.trailActPts) ?? 0,
    partialEnabled: draft.partialEnabled,
    partialMode: draft.partialMode,
    partialR: parseManualNumericInput(draft.partialR) ?? fb.partialR,
    partialPrice: parseManualNumericInput(draft.partialPrice),
    partialPct: parseManualNumericInput(draft.partialPct) ?? fb.partialPct,
  });
}

/**
 * Mengonversi ProtectionDraftState menjadi payload canonical SetMt5ProtectionInput.
 * Nilai fallback untuk bep_offset_pts, trail_dist_pts, dan trail_step_pts memakai satu sumber
 * kebenaran (DEFAULT_BROKER_PROTECTION_PRESET / fallbackPreset) agar identik di pre-setup & modal edit.
 */
export function toMt5ProtectionUpsertPayload(
  draft: ProtectionDraftState,
  ctx: {
    ticket: string;
    symbol: string;
    entryPrice?: number | null;
    stopLoss?: number | null;
    fallbackPreset?: Partial<BrokerDefaultProtectionPreset> | null;
  }
): SetMt5ProtectionInput {
  const fb = resolveBrokerDefaultProtection(ctx.fallbackPreset ?? DEFAULT_BROKER_PROTECTION_PRESET);
  const entry = ctx.entryPrice ?? 0;
  const sl = ctx.stopLoss ?? 0;
  const initialRiskPrice =
    Number.isFinite(entry) && entry > 0 && Number.isFinite(sl) && sl > 0
      ? Math.abs(entry - sl)
      : 0;

  return {
    ticket: ctx.ticket,
    symbol: ctx.symbol,
    bep_enabled: draft.bepEnabled,
    bep_trigger_r:
      draft.bepMode === 'r' ? (parseManualNumericInput(draft.bepTriggerR) ?? fb.bepTriggerR) : 0,
    bep_trigger_price:
      draft.bepMode === 'price' ? (parseManualNumericInput(draft.bepTriggerPrice) ?? 0) : 0,
    bep_offset_pts: parseManualNumericInput(draft.bepOffsetPts) ?? fb.bepOffsetPts,
    initial_risk_price: initialRiskPrice,
    trail_enabled: draft.trailEnabled,
    trail_dist_pts:
      draft.trailDistMode === 'pts'
        ? (parseManualNumericInput(draft.trailDistPts) ?? fb.trailDistPts)
        : 0,
    trail_step_pts: parseManualNumericInput(draft.trailStepPts) ?? fb.trailStepPts,
    trail_act_pts:
      draft.trailActMode === 'pts'
        ? (parseManualNumericInput(draft.trailActPts) ?? fb.trailActPts)
        : 0,
    trail_dist_r:
      draft.trailDistMode === 'r'
        ? (parseManualNumericInput(draft.trailDistR) ?? fb.trailDistR)
        : 0,
    trail_act_r:
      draft.trailActMode === 'r' ? (parseManualNumericInput(draft.trailActR) ?? 0) : 0,
    partial_enabled: draft.partialEnabled,
    partial_price:
      draft.partialMode === 'price' ? (parseManualNumericInput(draft.partialPrice) ?? 0) : 0,
    partial_r:
      draft.partialMode === 'r' ? (parseManualNumericInput(draft.partialR) ?? fb.partialR ?? 1) : 0,
    partial_pct: parseManualNumericInput(draft.partialPct) ?? fb.partialPct,
    bep_after_partial: draft.bepAfterPartial,
  };
}

/**
 * Mengonversi ProtectionDraftState menjadi payload pre-setup order baru bila ada aturan proteksi aktif.
 */
export function toMt5PreSetupPayload(
  draft: ProtectionDraftState,
  ctx: {
    ticket: string;
    symbol: string;
    entryPrice?: number | null;
    stopLoss?: number | null;
    fallbackPreset?: Partial<BrokerDefaultProtectionPreset> | null;
  }
): SetMt5ProtectionInput | undefined {
  if (!hasActiveProtectionDraft(draft)) return undefined;
  return toMt5ProtectionUpsertPayload(draft, ctx);
}
