// Adapter Pasar untuk Grafik Persamaan Sintetis (`formula:<expr>`)
import type { MarketProviderAdapter } from '../types';
import type { Candle, MarketSearchResult, TickerInfo } from '../../../types/market';
import { parseFormula, stripFormulaPrefix } from '../../formula/formulaExpressionEngine';
import {
  FormulaChartCoordinator,
  sharedFormulaChartCoordinator,
} from '../../formula/formulaChartCoordinator';

export class FormulaAdapter implements MarketProviderAdapter {
  id = 'formula';
  name = 'Formula (Synthetic Math)';
  private coordinator: FormulaChartCoordinator;

  constructor(coordinator: FormulaChartCoordinator = sharedFormulaChartCoordinator) {
    this.coordinator = coordinator;
  }

  async fetchTicker(symbol: string): Promise<TickerInfo> {
    const expr = stripFormulaPrefix(symbol);
    const parsed = parseFormula(expr);
    if (!parsed.ok) {
      return {
        symbol,
        name: expr,
        price: 0,
        change24h: 0,
        high24h: 0,
        low24h: 0,
        volume24h: 0,
      };
    }

    const stats = await this.coordinator.getFormulaTicker(parsed.canonicalSymbol);
    return {
      symbol: parsed.canonicalSymbol,
      name: parsed.displayExpression,
      price: stats.price,
      change24h: stats.change24h,
      high24h: stats.high24h,
      low24h: stats.low24h,
      volume24h: 0,
    };
  }

  async fetchBatchTickers(symbols: string[]): Promise<Record<string, TickerInfo>> {
    const result: Record<string, TickerInfo> = {};
    await Promise.all(
      symbols.map(async (sym) => {
        result[sym] = await this.fetchTicker(sym);
      })
    );
    return result;
  }

  async fetchCandles(symbol: string, interval: string, limit = 300): Promise<Candle[]> {
    const expr = stripFormulaPrefix(symbol);
    const { bars } = await this.coordinator.getFormulaBars(expr, interval, limit);
    return bars.map((b) => ({
      time: b.time,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: 0,
    }));
  }

  async searchSymbols(): Promise<MarketSearchResult[]> {
    // Formula dipratinjau secara live oleh SymbolSearchModal melalui Formula Preview Card
    return [];
  }
}
