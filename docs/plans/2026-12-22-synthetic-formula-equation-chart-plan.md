# Implementation Plan: Synthetic Formula / Equation Chart Engine (TradingView-Style Symbol Math)

- **Date**: 2026-12-22
- **Target Repo**: `trawangan` (post-`v0.75.0`)
- **Source**: `/grill-with-docs` structured design interview (Rounds 1–2)
- **Related ADRs**: Extends patterns from `ADR-0021` (Yahoo Finance & Dynamic Feeder Routing) and `ADR-0024` (Crypto Macro Index & Synthetic Basket Feeder)
- **Proposed New ADR**: `docs/adr/0036-synthetic-formula-expression-engine-and-cross-provider-spread-charting.md`

---

## 1. Goal & User Capabilities
Allow traders to type arbitrary mathematical symbol expressions directly into `SymbolSearchModal` (`Ctrl+K` or *Type-to-Search Canvas Guard*) and press **Enter** to plot a full interactive OHLC candlestick/line chart with timeframe switching, live updates, Pine Script indicators, drawings, watchlist tracking, and workspace persistence:

- **Ratios / Relative Strength**: `BTC/XAU`, `ETH/BTC`, `AAPL/VIX`, `GLD/BTCUSD`
- **Baskets & Spreads**: `(AAPL + GOOGL + AMZN + FB)^4`, `((AAPL*2) + (GOOG*3)) / BTCUSD`, `SOL - ETH*0.05`, `1 / DXY`
- **Explicit Exchange Prefixes**: `BINANCE:BTCUSDT / YAHOO:GC=F`, `BITUNIX:BTCUSDT.P / BITUNIX:XAUUSDT.P`, `BYBIT:SOLUSDT.P / BINANCE:ETHUSDT.P`
- **Smart `/` Disambiguation**: Normal single-venue pairs (`BTC/USDT`, `ETH/BTC`, `SOL/IDR`) continue to resolve as native exchange pairs; `/` expressions that are **not** a native quote pair (e.g., `BTC/XAU`, `AAPL/VIX`) or any expression containing `+`, `-`, `*`, `^`, `( )`, numeric scalars, or two explicit `EXCHANGE:SYMBOL` legs activate **Formula Mode**.

---

## 2. Locked Architectural Decisions
1. **Dedicated Provider Namespace (`providerId = 'formula'`)**:
   - Canonical symbol format: `formula:<normalized_expression>` (e.g., `formula:BINANCE:BTCUSDT/YAHOO:GC=F` or `formula:(YAHOO:AAPL*2+YAHOO:GOOG*3)/BINANCE:BTCUSDT`).
   - User-facing display format: clean human-readable formula (`BTC/XAU`, `(AAPL*2 + GOOG*3) / BTCUSD`) stored alongside the canonical resolved form so re-opening or editing preserves readability while guaranteeing deterministic feeder resolution.
2. **Cross-Market Timestamp Alignment = Carry-Forward (Forward-Fill)**:
   - When combining 24/7 crypto feeds with market-hours TradFi feeds (e.g., `BTC/XAU`), align to the **union timeline** (anchored to the highest-activity / primary leg's bar timestamps) and **carry forward the last known close** for any leg whose market is currently closed (flat synthetic OHLC `[prevClose, prevClose, prevClose, prevClose]` during closed intervals).
   - Track per-leg staleness (`isMarketClosed: boolean`, `lastBarTimeMs: number`) so the UI can display a subtle `"Market Closed · Carry-Forward"` indicator in the header tooltip.
3. **Full Terminal Parity (Aligned with ADR-0024 Crypto Macro Index)**:
   - **Supported**: Workspace persistence (single & multi-cell), Chart Tabs, Watchlist (`formula:...` with live polling), **Exchange-Aware Drawing Isolation** (`formula:<canonical_expr>`), Pine Script v6 indicators, Native Volume (disabled/hidden cleanly when synthetic volume is N/A, or optional primary-leg volume), Branded Snapshots, and **Foreground Price Alerts** (evaluated while chart is open).
   - **Cleanly Disabled**: **Opt-In Execution Bridge** (Manual Order Ticket shows clear non-tradable notice for synthetic formulas) and **Derivatives Telemetry** (Funding/OI strip hidden automatically).

---

## 3. Core Architecture & Modules

### Module 1: Formula Expression Engine (`src/lib/services/formula/formulaExpressionEngine.ts`)
Pure, zero-side-effect, deterministic TypeScript module (100% unit-testable without DOM or network):

1. **Tokenizer (`tokenizeFormula(input: string)`)**:
   - Recognizes:
     - **Numbers / Scalars**: `2`, `0.5`, `100.25` (including leading decimals `.5`).
     - **Operators**: `+`, `-`, `*`, `/`, `^` (and unary `-` / `+`, e.g., `-BTCUSDT` or `(-1)*DXY`).
     - **Parentheses**: `(`, `)`.
     - **Symbol Identifiers**: `EXCHANGE:SYMBOL` (e.g., `BITUNIX:XAUUSDT.P`, `YAHOO:GC=F`, `YAHOO:^IXIC`, `INDODAX:BTCIDR`, `BINANCE:BTCUSDT`) or bare tickers (`BTC`, `XAU`, `AAPL`, `BTCUSD`, `BTCUSDT.P`, `BBCA.JK`, `TOTAL2`, `BTC.D`).
   - Careful lexing rules:
     - `:` binds inside an `EXCHANGE:SYMBOL` token only when preceded by a known provider prefix (`BINANCE`, `BITUNIX`, `BYBIT`, `INDODAX`, `HYPERLIQUID`, `COINBASE`, `YAHOO`, `DUKASCOPY`, `MT5`, `MACRO`).
     - `^` is exponentiation **except** when immediately following `YAHOO:` or at symbol start for known index tickers like `^IXIC`, `^GSPC`, `^VIX` (handled cleanly via context-aware lexer rule: `^` after an operator or `(` or start-of-string followed by letters = Yahoo index symbol; `^` after a symbol/number/`)` = exponentiation operator).
     - `=` inside Yahoo futures tickers like `GC=F` or `CL=F` is permitted inside symbol tokens.

2. **AST Parser (`parseFormula(input: string)`)**:
   - Recursive-descent parser with standard mathematical precedence:
     1. Parentheses `( expr )`
     2. Exponentiation `^` (right-associative: `a^b^c = a^(b^c)`)
     3. Unary `+` / `-`
     4. Multiplicative `*` / `/` (left-associative)
     5. Additive `+` / `-` (left-associative)
   - **AST Node Types**:
     ```ts
     export type FormulaAstNode =
       | { kind: 'number'; value: number }
       | { kind: 'symbol'; raw: string; explicitProvider?: string; ticker: string }
       | { kind: 'unary'; op: '+' | '-'; operand: FormulaAstNode }
       | { kind: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: FormulaAstNode; right: FormulaAstNode };
     ```
   - **Safety Guardrails**:
     - Maximum unique symbol legs: **6** (prevents network fan-out abuse on giant formulas).
     - Maximum AST depth: **16**.
     - Rich diagnostic errors with character offset (`"Tanda kurung '(' di posisi 1 belum ditutup"`, `"Operator '/' di akhir ekspresi belum lengkap"`, `"Maksimal 6 simbol dalam satu formula"`).

3. **Smart Disambiguation (`detectFormulaIntent(query: string)`)**:
   - Returns `{ isFormula: boolean; confidence: 'explicit' | 'ratio' | 'none'; reason?: string }`:
     - `'explicit'`: Contains `+`, `*`, `^`, `(`, `)`, or `-` between tokens (not a hyphenated ticker like `BTC-USD`), or contains `>`1 `/` operators, or contains `/` where either side has an explicit `EXCHANGE:` prefix.
     - `'ratio'`: Exactly one `/` between two tokens `A/B` where `B` is **NOT** a standard quote currency for a native single-venue pair (`USDT`, `USDC`, `USD`, `IDR`, `EUR`, `BTC`, `ETH`, `BNB`) **OR** `A` and `B` belong to different asset classes (e.g., `BTC/XAU`, `ETH/GOLD`, `AAPL/VIX`, `GLD/BTCUSD`).
     - Note: Even for `ETH/BTC`, if user explicitly prefixes (`BINANCE:ETHUSDT/BINANCE:BTCUSDT`), it resolves as `'explicit'` formula; if bare `ETH/BTC`, native pair ranks first and formula preview can still be offered cleanly if no direct pair exists.

4. **Symbol Leg Resolver (`resolveFormulaLegs(ast)`)**:
   - Resolves each `symbol` node using `Symbol Aliasing Engine` + `instrumentIdentity.ts` + `Dynamic Feeder Context`:
     - If `explicitProvider` is set (e.g., `BITUNIX:XAUUSDT.P`), lock `providerId = 'bitunix'`, `symbol = 'XAUUSDT.P'`.
     - If bare ticker (e.g., `BTC` -> `binance:BTCUSDT`, `XAU` -> `yahoo:GC=F` or `bitunix:XAUUSDT.P`, `AAPL` -> `yahoo:AAPL`, `VIX` -> `yahoo:^VIX`, `BTCUSD` -> `binance:BTCUSDT`, `TOTAL` -> `macro:TOTAL`).
   - Returns canonical normalized formula string + human display string + list of resolved `FormulaLegDescriptor[]`.

---

### Module 2: Time-Aligned OHLC Synthesizer (`src/lib/services/formula/formulaMath.ts`)
Pure math module for evaluating an AST over aligned bar series:

1. **Timeline Alignment (`alignLegSeries(legs, timeframeMs)`)**:
   - Normalize all leg timestamps to exact bar open boundaries (`Math.floor(t / tfMs) * tfMs`).
   - Build sorted union of timestamps across all legs (bounded to the earliest timestamp where **every** leg has at least 1 prior bar, so the left edge never produces `NaN`).
   - **Carry-Forward Rule**: For each timestamp `t` and each leg `L`:
     - If `L` has a native bar at `t`, use `{ o, h, l, c }`.
     - Otherwise, carry forward `L`'s most recent close `prevC` as `{ o: prevC, h: prevC, l: prevC, c: prevC }` and mark `carriedForward = true`.
2. **OHLC Evaluation (`synthesizeFormulaBars(ast, alignedRows)`)**:
   - Evaluate `open = eval(ast, O_map)` and `close = eval(ast, C_map)`.
   - **Safe High / Low Bounds** (critical for division & subtraction!):
     - Naive `high = eval(H_map)` is mathematically wrong for ratios like `A / B` (where `max(A/B)` occurs at `A.high / B.low`, NOT `A.high / B.high`!).
     - Use **interval arithmetic / corner evaluation**:
       - For each leg, its bar price spans `[low, high]`.
       - Propagate `[minVal, maxVal]` intervals bottom-up through AST operations (`+`, `-`, `*`, `/`, `^`, unary `-`):
         - `[a, b] + [c, d] = [a+c, b+d]`
         - `[a, b] - [c, d] = [a-d, b-c]`
         - `[a, b] * [c, d] = [min(ac,ad,bc,bd), max(ac,ad,bc,bd)]`
         - `[a, b] / [c, d]` (when `0 ∉ [c, d]`): `[min(a/c,a/d,b/c,b/d), max(a/c,a/d,b/c,b/d)]`
         - Power `^`: monotonic interval bounds for positive bases, safe NaN/Infinity filter otherwise.
       - Clamp final synthetic candle:
         - `high = Math.max(open, close, intervalMax)`
         - `low = Math.min(open, close, intervalMin)`
       - Skip/drop any bar producing `NaN`, `Infinity`, or division by zero (`denom === 0`).
   - Volume: set `volume: 0` (synthetic spread has no native volume).

---

### Module 3: Multi-Provider Coordinator & Vela Provider
1. **`src/lib/services/formula/formulaChartCoordinator.ts`**
   - Coordinates parallel candle fetches across heterogeneous providers (`binance`, `bitunix`, `bybit`, `yahoo`, `indodax`, `hyperliquid`, `coinbase`, `dukascopy`, `mt5`, `macro`) via `marketDataService` / provider factories.
   - Implements short-TTL per-leg bar caching (prevents hammering upstream APIs when editing coefficients like `AAPL*2` -> `AAPL*3`).
   - Exposes `getFormulaSnapshotMeta(canonicalExpr)` returning each leg's latest price, 24h change, venue, and `isMarketClosed` status for the Header tooltip & Watchlist ticker.

2. **`src/lib/services/formula/formulaChartProvider.ts`**
   - Implements the exact Vela provider contract (mirroring `MacroIndexProvider` in `src/lib/services/macroIndexProvider.ts`):
     - `info()` -> `{ name: 'formula', displayName: 'Formula (Synthetic)', capabilities: { enumerate: false, stream: true, symbolInfo: true } }`
     - `getBars(ticker, timeframe, range)` -> parses formula, fetches all legs in parallel, synthesizes aligned OHLC via `formulaMath.ts`, supports backward pagination cleanly (returns `[]` when oldest overlapping leg data is exhausted).
     - `getSymbolInfo(ticker)` -> adaptive decimal precision based on current evaluated value magnitude (e.g., `BTC/XAU ≈ 25.40` -> 2–4 decimals; `ETH/BTC ≈ 0.035` -> 5–6 decimals; `(AAPL+GOOGL)^4` -> scientific/compact precision).
     - `subscribe(ticker, interval, onBar)` -> uses `createPollingSubscription` (3s–5s cadence for crypto legs, piggybacking cached TradFi legs) + optional WS fan-in so the forming synthetic candle ticks live on the chart!

3. **`src/lib/services/market/adapters/formulaAdapter.ts`**
   - Implements `MarketProviderAdapter` (`id = 'formula'`) registered in `src/lib/services/market/index.ts`.
   - Powers Watchlist polling (`fetchTicker` / `fetchBatchTickers`) and `fetchCandles` for saved formula items.

4. **Registration & Routing Seams**:
   - `src/lib/services/chartSessionController.ts` (~line 1213): register `formula: () => new FormulaChartProvider({ healthSink: this.feedHealthSink })`.
   - `src/lib/services/instrumentIdentity.ts`: recognize `formula:` prefix / `providerId === 'formula'` without mutating or stripping operators (`+`, `-`, `*`, `/`, `^`, `(`, `)`).
   - `src/lib/services/market/symbolSearchGrouping.ts`: add `formula` badge (`fx`, accent color `#a855f7` or Neo-Quant brand highlight).
   - `src/lib/services/market/derivativesTelemetryService.ts` & `src/lib/components/right-dock/OrderExecutionTab.svelte`: bypass/disable telemetry and order placement cleanly when `providerId === 'formula'`.

---

## 4. UI/UX Design (Neo-Quant Tonal Shell Improvisation)

### A. `SymbolSearchModal.svelte` — Live Formula Preview Card & Helper Strip
1. **Live Formula Preview Card** (pinned at top of results whenever `detectFormulaIntent(searchQuery).isFormula === true`):
   - **Header Row**: `fx FORMULA` pill badge + `"Tekan Enter untuk plot grafik"` hint.
   - **Visual Expression Bar**: Renders the parsed expression as clean inline tokens:
     - Each resolved symbol is a tonal chip showing `[EXCHANGE_BADGE · SYMBOL]` (e.g., `BN · BTCUSDT` and `YH · GC=F (XAU)`), clickable to cycle/switch preferred exchange if ambiguous.
     - Operators (`÷`, `×`, `+`, `−`, `^`, `(`, `)`) rendered in crisp monospace (`mono-nums`).
   - **Inline Validation State**:
     - Valid: Emerald/brand subtle border + live resolved leg count (e.g., `"2 sumber · Carry-forward 24/7"`).
     - Incomplete/Invalid (while user is still typing, e.g., `BTC/` or `(AAPL + GOOGL`): Muted amber inline hint explaining what's missing (`"Lanjutkan mengetik simbol kedua..."` or `"Tutup tanda kurung ')'"`), without intrusive error modals.
   - **Keyboard Navigation**: Pressing **Enter** when the Formula Preview Card is valid and highlighted immediately selects `{ symbol: canonicalExpr, providerId: 'formula', displayName }`.

2. **Formula Helper Strip** (compact, non-intrusive single row right under the search input):
   - Always toggleable or auto-revealed when typing an operator / clicking a tiny `fx` icon button inside the search input box (keeps normal symbol search 100% uncluttered!).
   - Contains:
     - Quick-insert operator buttons: `/` `+` `-` `*` `^` `( )` (inserts at cursor position in the search input and keeps focus).
     - Clickable starter presets: `BTC/XAU`, `ETH/BTC`, `(SOL+SUI)/BTC`, `AAPL/VIX`.

### B. `Header.svelte` — Formula Pill, Component Tooltip & Quick-Edit
1. **Compact Formula Title + `fx` Badge**:
   - Displays human-readable formula (e.g., `BTC/XAU` or `((AAPL*2)+(GOOG*3))/BTCUSD` truncated gracefully with ellipsis on narrow viewports) preceded by a crisp `fx` tonal badge.
2. **Rich Component Breakdown Tooltip (on hover)**:
   - Lists each constituent leg:
     - `BINANCE · BTCUSDT` — live price + 24h %
     - `YAHOO · GC=F (XAU)` — live price + status dot (`Live` green or `Market Closed · Carry-Forward` amber)
3. **Click-to-Edit Formula**:
   - Clicking the active formula symbol pill in `Header.svelte` opens `SymbolSearchModal` **pre-populated** with the current formula string (cursor at end, `fx` helper strip open) so the user can tweak multipliers or swap a leg in 2 seconds.

### C. Watchlist & Workspace Persistence
- Clicking "+ Add to Watchlist" while viewing a formula chart saves `formula:<canonical_expr>` with its human label (`BTC/XAU`).
- Watchlist rows for `formula:` render the `fx` badge and poll evaluated price + 24h % via `FormulaAdapter`.
- Workspace save/restore (`workspaceService.ts`) persists `providerId: 'formula'` and `symbol: 'formula:...'` seamlessly in both single-chart and multi-cell layouts.

---

## 5. Documentation & Governance Updates (Part of Implementation)
1. **New ADR**: `docs/adr/0036-synthetic-formula-expression-engine-and-cross-provider-spread-charting.md` documenting:
   - Why interval-arithmetic OHLC synthesis was chosen over naive `H/H`, `L/L`.
   - Why carry-forward alignment was chosen over strict inner-join for 24/7 vs TradFi mixes.
   - Safety limits (max 6 legs, max AST depth 16, read-only execution guard).
2. **`GLOSSARY.md` Additions**:
   - **Synthetic Formula Chart**: Grafik candlestick/garis sintetis yang dihitung secara lokal dari persamaan matematika antar-simbol lintas bursa (`+`, `-`, `*`, `/`, `^`, `( )`).
   - **Formula Expression Engine**: Parser AST deterministik tanpa LLM yang memvalidasi, mendisambiguasi operator `/`, dan menormalkan persamaan simbol menjadi identitas kanonik `formula:<expr>`.
   - **Cross-Market Carry-Forward Alignment**: Mekanisme penyelarasan timestamp lintas kelas aset yang membawa harga penutupan terakhir instrumen TradFi saat pasar libur agar rasio terhadap kripto 24/7 tetap kontinu.

---

## 6. Phased Implementation & Verification Plan

### Phase 1: Pure Engine & Math Core (Zero UI coupling)
- Implement `formulaExpressionEngine.ts` + `formulaMath.ts`.
- Write unit tests `tests/formulaExpressionEngine.test.ts` and `tests/formulaMath.test.ts`:
  - Precedence & associativity (`2+3*4`, `(AAPL+GOOGL+AMZN+FB)^4`, `((AAPL*2)+(GOOG*3))/BTCUSD`).
  - Unary minus, decimal scalars, `EXCHANGE:SYMBOL` prefixes, Yahoo `^VIX` / `GC=F` tickers.
  - `/` disambiguation (`BTC/USDT` -> native pair; `BTC/XAU` -> ratio formula; `BINANCE:BTCUSDT/YAHOO:GC=F` -> explicit formula).
  - Interval-arithmetic OHLC verification for `A/B` (proving `high >= A.high / B.low` and `low <= A.low / B.high`).
  - Carry-forward alignment across weekend gap (crypto 24/7 + TradFi Friday close -> Monday open).
  - Error cases: unclosed parens, trailing operator, division by zero, >6 legs.

### Phase 2: Coordinator, Vela Provider & Adapter Wiring
- Implement `formulaChartCoordinator.ts`, `formulaChartProvider.ts`, `formulaAdapter.ts`.
- Wire into `chartSessionController.ts`, `market/index.ts`, `instrumentIdentity.ts`, `derivativesTelemetryService.ts`, and `OrderExecutionTab.svelte`.
- Write integration tests `tests/formulaProviderAndWorkspace.test.ts`:
  - Multi-provider bar fetch & synthesis (`binance` + `yahoo` + `bitunix`).
  - Workspace save/restore + Watchlist polling + Drawing scope isolation (`formula:...`).
  - Execution Bridge & Derivatives Telemetry cleanly disabled on `providerId === 'formula'`.

### Phase 3: UI/UX (`SymbolSearchModal` + `Header` + `Watchlist`) & Docs
- Implement Live Formula Preview Card, `fx` toggle & Formula Helper Strip in `SymbolSearchModal.svelte`.
- Implement `fx` header pill, component breakdown tooltip (with carry-forward market-closed status), and click-to-edit flow in `Header.svelte`.
- Write UI/search tests `tests/formulaSearchModal.test.ts`.
- Add `ADR-0036` and update `GLOSSARY.md`.
