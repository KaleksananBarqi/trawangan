/**
 * Layanan pembangun Caption Maker otomatis untuk Snapshot Setup Trading.
 * Menghasilkan teks ringkas siap copas ke grup (Telegram/WA/Discord/X).
 */

import { formatPlanPrice, type ParsedTradingPlan } from './planParserService';

export interface SetupCaptionMetadata {
  symbol: string;
  timeframe?: string;
}

export interface SetupCaptionOptions {
  includeThesis?: boolean;
  includeHashtags?: boolean;
}

/**
 * Menghapus label epistemik internal ([FAKTA], [INFERENSI], [SPEKULASI])
 * agar narasi Trade Thesis terbaca natural di grup.
 */
export function cleanEpistemicTags(text: string | undefined | null): string {
  if (!text) return '';
  return text
    .replace(/\[(FAKTA|INFERENSI|SPEKULASI)\]\s*/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Mengekstrak ticker dasar untuk hashtag (mis. BTCUSDT -> BTC, XAUUSD -> XAU, BBCA.JK -> BBCA).
 */
export function extractBaseAssetHashtag(symbol: string): string | null {
  const clean = (symbol || '').trim().toUpperCase().replace(/[^A-Z0-9.]/g, '');
  if (!clean) return null;
  const noExchange = clean.includes('.') ? clean.split('.')[0] : clean;
  const stripped = noExchange.replace(/(USDT|USDC|FDUSD|BUSD|USD|IDR|PERP)$/i, '');
  const base = stripped.length >= 2 ? stripped : noExchange;
  if (!base || base === clean.replace(/\./g, '')) return null;
  return base;
}

/**
 * Membangun baris hashtag unik (terdeduplikasi) termasuk #NFA #DYOR #DWYOR.
 */
function buildHashtagLine(rawSymbol: string, extraTags: Array<string | null> = []): string {
  const symTag = rawSymbol.replace(/[^A-Z0-9]/g, '');
  const base = extractBaseAssetHashtag(rawSymbol);
  const uniqueTags = Array.from(
    new Set(
      [
        symTag ? `#${symTag}` : null,
        base ? `#${base}` : null,
        ...extraTags,
        '#TradingSetup',
        '#NFA',
        '#DYOR',
        '#DWYOR'
      ].filter((x): x is string => Boolean(x))
    )
  );
  return uniqueTags.join(' ');
}

/**
 * Membangun teks caption setup trading otomatis siap salin.
 */
export function buildSetupCaption(
  plan: (ParsedTradingPlan & { id?: string; symbol?: string }) | null | undefined,
  meta: SetupCaptionMetadata,
  options: SetupCaptionOptions = {}
): string {
  const includeThesis = options.includeThesis !== false;
  const includeHashtags = options.includeHashtags !== false;

  const rawSymbol = (plan?.symbol || meta.symbol || 'UNKNOWN').trim().toUpperCase();
  const tf = (meta.timeframe || '').trim().toUpperCase();

  if (!plan) {
    const header = tf ? `📊 ${rawSymbol} · ${tf}` : `📊 ${rawSymbol}`;
    if (!includeHashtags) return header;
    return `${header}\n\n${buildHashtagLine(rawSymbol)}`;
  }

  const isBearish = plan.bias === 'bearish';
  const biasEmoji = isBearish ? '🔴' : '🟢';
  const biasWord = isBearish ? 'SHORT' : 'LONG';

  const lines: string[] = [
    tf ? `${biasEmoji} ${biasWord} ${rawSymbol} · ${tf}` : `${biasEmoji} ${biasWord} ${rawSymbol}`,
    ''
  ];

  // Entry (termasuk Dual-Entry E1/E2 bila ada)
  const entryStr = formatPlanPrice(plan.entry);
  if (Array.isArray(plan.entries) && plan.entries.length > 1) {
    const parts = plan.entries.map((e, i) => {
      const lbl = e.label || `E${i + 1}`;
      const wt = typeof e.weight === 'number' && !isNaN(e.weight) ? ` ${e.weight}%` : '';
      return `${lbl}: ${formatPlanPrice(e.price)}${wt}`;
    });
    lines.push(`📌 Entry: ${entryStr} (${parts.join(' | ')})`);
  } else {
    lines.push(`📌 Entry: ${entryStr}`);
  }

  // Daftar Target Take Profit
  if (Array.isArray(plan.targets) && plan.targets.length > 0) {
    plan.targets.forEach((t, i) => {
      const label = t.label || `TP${i + 1}`;
      const priceStr = formatPlanPrice(t.price);
      const rText =
        typeof t.rMultiple === 'number' && Number.isFinite(t.rMultiple)
          ? ` (${t.rMultiple >= 0 ? '+' : ''}${t.rMultiple.toFixed(2)}R)`
          : '';
      lines.push(`🎯 ${label}: ${priceStr}${rText}`);
    });
  }

  // Stop Loss
  if (typeof plan.stopLoss === 'number' && Number.isFinite(plan.stopLoss) && plan.stopLoss > 0) {
    lines.push(`🛑 SL: ${formatPlanPrice(plan.stopLoss)} (-1.00R)`);
  }

  // Trade Thesis
  if (includeThesis) {
    const rawThesis =
      plan.tradeThesis ||
      (plan.conclusion as { tradeThesis?: string } | undefined)?.tradeThesis ||
      plan.definition;
    const thesis = cleanEpistemicTags(rawThesis);
    if (thesis) {
      lines.push('', '📝 Trade Thesis:', thesis);
    }
  }

  // Hashtag otomatis + wajib #NFA #DYOR #DWYOR
  if (includeHashtags) {
    lines.push('', buildHashtagLine(rawSymbol, [`#${biasWord}`]));
  }

  return lines.join('\n');
}
