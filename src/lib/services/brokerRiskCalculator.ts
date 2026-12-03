/**
 * Kalkulator Ukuran Posisi & Metrik Risiko/Imbalan untuk Order Manual (ADR-0031 v2)
 *
 * Menghitung ukuran Lot / Quantity otomatis dari mode `lot`, `risk_pct`, atau `risk_usd`
 * menggunakan spesifikasi kontrak instrumen asli MT5 (`contractSize`, `tickValue`, `point`,
 * `volumeMin`, `volumeStep`, `volumeMax`) maupun pasar Crypto (`contractSize = 1`).
 */

import type { Mt5MarketWatchSymbol } from './brokerBridgeService';

export type OrderSizingMode = 'lot' | 'risk_pct' | 'risk_usd';

export interface ContractRiskSpec {
  point: number;
  tickSize: number;
  tickValue: number;
  contractSize: number;
  volumeMin: number;
  volumeStep: number;
  volumeMax: number;
}

export interface RiskCalculationInput {
  sizingMode: OrderSizingMode;
  sizingValue: number;
  accountBalance: number;
  entryPrice: number;
  stopLossPrice?: number;
  takeProfitPrice?: number;
  spec?: Partial<ContractRiskSpec> | null;
}

export interface RiskCalculationOutput {
  quantity: number;
  riskUsd: number | null;
  riskPct: number | null;
  rewardUsd: number | null;
  rrMultiple: number | null;
  usedFallbackSpec: boolean;
}

const DEFAULT_SPEC: ContractRiskSpec = {
  point: 0.01,
  tickSize: 0.01,
  tickValue: 0,
  contractSize: 1,
  volumeMin: 0.001,
  volumeStep: 0.001,
  volumeMax: 10000,
};

/**
 * Membangun `ContractRiskSpec` dari metadata MarketWatch MT5 (atau fallback Crypto jika tidak ada).
 */
export function buildRiskSpecFromMt5Symbol(sym?: Mt5MarketWatchSymbol | null): ContractRiskSpec {
  if (!sym) return { ...DEFAULT_SPEC };
  const point = sym.point > 0 ? sym.point : 0.00001;
  const tickSize = sym.tick_size > 0 ? sym.tick_size : point;
  return {
    point,
    tickSize,
    tickValue: sym.tick_value && sym.tick_value > 0 ? sym.tick_value : 0,
    contractSize: sym.contract_size && sym.contract_size > 0 ? sym.contract_size : 1,
    volumeMin: sym.volume_min && sym.volume_min > 0 ? sym.volume_min : 0.01,
    volumeStep: sym.volume_step && sym.volume_step > 0 ? sym.volume_step : 0.01,
    volumeMax: sym.volume_max && sym.volume_max > 0 ? sym.volume_max : 100,
  };
}

/**
 * Menghitung nilai USD per 1.0 unit pergerakan harga untuk 1.0 lot/koin.
 */
export function resolveUsdPerPriceUnitPerLot(spec?: Partial<ContractRiskSpec> | null): {
  usdPerUnit: number;
  usedFallback: boolean;
} {
  const tickSize = spec?.tickSize && spec.tickSize > 0 ? spec.tickSize : 0;
  const tickValue = spec?.tickValue && spec.tickValue > 0 ? spec.tickValue : 0;
  if (tickSize > 0 && tickValue > 0) {
    return { usdPerUnit: tickValue / tickSize, usedFallback: false };
  }
  const contractSize = spec?.contractSize && spec.contractSize > 0 ? spec.contractSize : 1;
  return {
    usdPerUnit: contractSize,
    usedFallback: !(spec?.contractSize && spec.contractSize > 0),
  };
}

/**
 * Membulatkan ukuran Lot/Quantity sesuai kelipatan `volumeStep` serta batas `[volumeMin, volumeMax]`.
 */
export function alignVolumeToStep(
  rawVolume: number,
  minVol: number,
  stepVol: number,
  maxVol: number
): number {
  if (!Number.isFinite(rawVolume) || rawVolume <= 0) return minVol;
  const safeStep = stepVol > 0 ? stepVol : 0.01;
  const safeMin = minVol > 0 ? minVol : safeStep;
  const safeMax = maxVol >= safeMin ? maxVol : safeMin;

  const steps = Math.floor((rawVolume + 1e-12) / safeStep);
  const aligned = steps * safeStep;
  const clamped = Math.max(safeMin, Math.min(safeMax, aligned));

  const stepStr = safeStep.toString();
  const decimals = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;
  return Number(clamped.toFixed(Math.min(8, Math.max(decimals, 2))));
}

/**
 * Menghitung ukuran lot/qty otomatis dan metrik risiko `$` / `R:R` untuk Order Ticket.
 */
export function calculateManualOrderSize(input: RiskCalculationInput): RiskCalculationOutput {
  const spec: ContractRiskSpec = {
    ...DEFAULT_SPEC,
    ...(input.spec || {}),
  };
  const { usdPerUnit, usedFallback } = resolveUsdPerPriceUnitPerLot(spec);
  const slDist =
    input.entryPrice > 0 && input.stopLossPrice && input.stopLossPrice > 0
      ? Math.abs(input.entryPrice - input.stopLossPrice)
      : 0;
  const tpDist =
    input.entryPrice > 0 && input.takeProfitPrice && input.takeProfitPrice > 0
      ? Math.abs(input.takeProfitPrice - input.entryPrice)
      : 0;

  let quantity = 0;
  if (input.sizingMode === 'lot') {
    quantity = Number.isFinite(input.sizingValue) && input.sizingValue > 0 ? input.sizingValue : 0;
  } else if (slDist > 0 && input.sizingValue > 0) {
    const targetRiskUsd =
      input.sizingMode === 'risk_pct'
        ? (Math.max(0, input.accountBalance) * input.sizingValue) / 100
        : input.sizingValue;
    if (targetRiskUsd > 0 && usdPerUnit > 0) {
      const rawQty = targetRiskUsd / (slDist * usdPerUnit);
      quantity = alignVolumeToStep(rawQty, spec.volumeMin, spec.volumeStep, spec.volumeMax);
    }
  }

  const riskUsd =
    quantity > 0 && slDist > 0 ? Number((quantity * slDist * usdPerUnit).toFixed(2)) : null;
  const riskPct =
    riskUsd !== null && input.accountBalance > 0
      ? Number(((riskUsd / input.accountBalance) * 100).toFixed(2))
      : null;
  const rewardUsd =
    quantity > 0 && tpDist > 0 ? Number((quantity * tpDist * usdPerUnit).toFixed(2)) : null;
  const rrMultiple =
    riskUsd !== null && riskUsd > 0 && rewardUsd !== null
      ? Number((rewardUsd / riskUsd).toFixed(2))
      : null;

  return {
    quantity,
    riskUsd,
    riskPct,
    rewardUsd,
    rrMultiple,
    usedFallbackSpec: usedFallback,
  };
}

/**
 * Menghitung estimasi PnL ($) dan rasio R untuk label garis SL / TP di kanvas chart.
 */
export function calculateLevelMetrics(params: {
  side: 'LONG' | 'SHORT' | 'BUY' | 'SELL';
  entryPrice: number;
  levelPrice: number;
  quantity: number;
  referenceSlPrice?: number | null;
  spec?: Partial<ContractRiskSpec> | null;
}): { usdDelta: number; rMultiple: number | null } {
  const { usdPerUnit } = resolveUsdPerPriceUnitPerLot(params.spec);
  const isLong = params.side === 'LONG' || params.side === 'BUY';
  const signedDiff = isLong
    ? params.levelPrice - params.entryPrice
    : params.entryPrice - params.levelPrice;
  const usdDelta = Number((signedDiff * params.quantity * usdPerUnit).toFixed(2));

  let rMultiple: number | null = null;
  if (params.referenceSlPrice && params.referenceSlPrice > 0) {
    const riskDist = Math.abs(params.entryPrice - params.referenceSlPrice);
    if (riskDist > 0) {
      rMultiple = Number((signedDiff / riskDist).toFixed(2));
    }
  }
  return { usdDelta, rMultiple };
}
