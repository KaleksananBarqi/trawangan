# Implementation Plan: Ergonomics (Favorites Bar Shortcuts), Indicator Visibility Workspace Persistence, & Bitunix Full Catalog (Futures TradFi/Coin-M + Spot USDC)

- **Date**: 2026-12-22
- **Target Repo**: `trawangan` (post-`v0.75.0`)
- **Source**: `/grill-with-docs` structured design interview (Rounds 1–2)
- **Scope**: 3 independent, high-value tracks bundled into one fast-shipping release batch:
  1. **Track A**: Keyboard Shortcuts & Persistence for Floating Favorites Bar (`Bilah Alat Favorit`) + Drawing Tool Shortcut Parity Audit
  2. **Track B**: Indicator Visibility (`visible: false` / Eye Toggle) Persistence & Restoration in Workspace (Pine, Native, Native Volume Overlay, & Bulk Hide)
  3. **Track C**: Unified Bitunix Dynamic Live Catalog — Futures (`fapi.bitunix.com` 780+ contracts including TradFi metals/stocks/ETFs & Coin-M) + Spot (`openapi.bitunix.com` including `USDC` pairs)

---

## Track A: Bilah Alat Favorit Shortcuts & Drawing Tool Shortcut Audit

### Problem Statement & Verified Root Cause
1. In `src/lib/components/DrawingToolbar.svelte`:
   - `isFavoritesBarVisible` is a component-local `$state(true)` (line 141) with **no persistence** to SQLite UI preferences and **no command binding** in `commandDispatcher.ts`.
   - Toggling the Floating Favorites Bar (`Bilah Alat Favorit`) only works via mouse click (`onclick={() => (isFavoritesBarVisible = !isFavoritesBarVisible)}` at line 786).
2. In `src/lib/services/commandDispatcher.ts` vs `src/lib/services/drawingToolsService.ts` vs `src/lib/services/chartDrawingController.ts`:
   - `Alt+T` is bound to `toggle-left-toolbar` (Left Drawing Toolbar, line 561), while `chartDrawingController.ts:3149` still binds `draw-trendline` (potential orphan/mismatched command ID or missing shortcut badge parity).
   - Several tools pinned in the Favorites Bar display shortcut badges from `drawingToolsService.ts`, or users expect both a toggle shortcut for the Favorites Bar itself and reliable shortcut dispatch for every favorited drawing tool.

### Design Decisions (Locked)
- **Dedicated Toggle Shortcut**: Register `toggle-favorites-bar` in `commandDispatcher.ts` on **`Alt+Shift+F`** (verified free in `commandDispatcher.ts`; does not collide with `Alt+F` Fibonacci or `Alt+B`/`Alt+Shift+B`).
  - Category: `'Alat Gambar (Drawing Tools)'`
  - Description (ID/Arekan/EN aligned): `'Tampilkan atau sembunyikan Bilah Alat Favorit melayang (Floating Favorites Bar)'`
  - Match rule: `{ alt: true, shift: true, ctrlOrMeta: false, exactModifiers: true, key: 'f', code: 'KeyF' }`
- **UI Preference Persistence**: Persist `favoritesBarVisible: boolean` (default `true`) inside `drawingToolsService.ts` via `PersistenceService` UI preference key `'drawings_fav_visible'` (alongside existing `'drawings_favorites'` and `'drawings_fav_pos'`).
- **Full Shortcut Parity Audit**: Verify every entry in `drawingToolsService.ts` (`TOOL_COMMAND_MAP` / `tool.shortcut`) maps 1:1 to a registered command ID in `commandDispatcher.ts` and an active handler in `chartDrawingController.ts` / `src/routes/+page.svelte`. Eliminate dead badges or unregistered command IDs (specifically verify `draw-trendline`, `draw-hline`, `draw-vline`, `draw-fibonacci`, `draw-position`, `draw-handpull`, `draw-gesture`).

### File-by-File Implementation Steps

1. **`src/lib/services/persistence/types.ts`**
   - Add `'drawings_fav_visible'` to the `UiPreferenceKey` union type.

2. **`src/lib/services/drawingToolsService.ts`**
   - Extend `DrawingToolsPreferences` interface with `favoritesBarVisible: boolean`.
   - In `DrawingToolsPreferencesManager`:
     - Add `private memoryFavBarVisible = true;`.
     - Hydrate from `this.persistence.getUiPreferenceSync<boolean>('drawings_fav_visible')` inside `hydrateFromPersistence()` (default `true` when undefined).
     - Add `getFavoritesBarVisible(): boolean`, `setFavoritesBarVisible(visible: boolean): void`, and `toggleFavoritesBarVisible(): boolean` (writes to `'drawings_fav_visible'` and emits subscriber notification).
   - Export top-level helpers: `getFavoritesBarVisible`, `setFavoritesBarVisible`, `toggleFavoritesBarVisible`.
   - Audit `TOOL_COMMAND_MAP` and every `shortcut` label on tool definitions to match `commandDispatcher.ts` `SHORTCUT_REGISTRY` verbatim.

3. **`src/lib/services/commandDispatcher.ts`**
   - Add `toggle-favorites-bar` (`Alt+Shift+F`) right next to `toggle-left-toolbar` (`Alt+T`).
   - Verify `draw-trendline` (and every drawing tool command ID bound in `chartDrawingController.ts`) has an active non-conflicting shortcut definition or clean removal of stale labels if unassigned.
   - Ensure `ShortcutCheatsheetModal.svelte` & `settings/HelpTab.svelte` automatically surface `toggle-favorites-bar` via `filterShortcuts` / `getShortcutsByCategory`.

4. **`src/lib/components/DrawingToolbar.svelte` & `src/routes/+page.svelte`**
   - Initialize `isFavoritesBarVisible` from `getFavoritesBarVisible()` and sync on `drawingToolsPreferences` subscription updates.
   - Replace direct `isFavoritesBarVisible = !isFavoritesBarVisible` and close-button `isFavoritesBarVisible = false` with `toggleFavoritesBarVisible()` / `setFavoritesBarVisible(false)`.
   - Attach `commandId: 'toggle-favorites-bar'` to the Favorites Bar toggle button tooltip (`DrawingToolbar.svelte:782`) so the `Alt+Shift+F` badge renders in the Neo-Quant tooltip.
   - In `src/routes/+page.svelte` (near line 1030 alongside `toggle-left-toolbar`), bind `commandDispatcher.bindHandler('toggle-favorites-bar', () => { toggleFavoritesBarVisible(); ... })` with system log feedback.
   - Guard edge case: if `favoriteToolIds.length === 0` when `Alt+Shift+F` is pressed, show a brief non-blocking toast/status hint (*"Belum ada alat di Bilah Favorit — klik ikon bintang pada alat gambar untuk menyematkan"*).

### Verification & Regression Tests (Track A)
- Add/extend test suite in `tests/institutionalShortcutSuite.test.ts` and `tests/drawingToolsService.test.ts`:
  1. `Alt+Shift+F` matches `toggle-favorites-bar` with zero key conflict across the entire `SHORTCUT_REGISTRY`.
  2. `toggleFavoritesBarVisible()` persists to `PersistenceService` (`drawings_fav_visible`) and survives re-hydration.
  3. Automated parity assertion: every `commandId` referenced in `drawingToolsService.ts` exists in `commandDispatcher.ts`, and every displayed `tool.shortcut` matches the formatted keys of its registered command.

---

## Track B: Indicator Visibility (`visible: false`) Persistence in Workspace

### Problem Statement & Verified Root Causes
When a user hides an indicator using the eye icon (`logo tutup mata`), the hidden state does not survive workspace save/reload or workspace switching. Code inspection uncovered **4 interacting gaps**:

1. **Canvas Legend Eye Click Doesn't Sync `indicatorRegistry`** (`src/lib/services/chartSessionController.ts:2005`):
   ```ts
   chart.on('indicator:visibility', () => {
     this.notifyActiveIndicators();
     this.emitPersistableChange('indicator:visibility');
   });
   ```
   When Vela's built-in legend eye button toggles visibility on a study handle, `indicatorRegistry` (`entry.visible`) is **never updated** from the event payload or live handle. Subsequent calls to `getActiveIndicators()` / `getNativeIndicators()` that fall back to `reg?.visible` or sync across cells read stale `visible: true`.
2. **Multi-Cell Sync & `applyCellsSnapshot` Drift**:
   - In multi-cell workspaces (`syncConfig.indicators === true`), clicking the eye icon on Vela's legend only mutates the clicked cell's handle unless propagated to `indicatorRegistry` and follower cells.
   - During restore (`chartSessionController.ts:5018-5028`), single-cell restore adds Pine indicators first (default `visible: true`) and then looks up by `a.title === ind.title` to call `toggleIndicatorVisibility`. This breaks when:
     - Multiple instances share the same `title` (e.g., two EMAs),
     - `addPineIndicator` resolves asynchronously before Vela finalizes the study ID/handle, or
     - `applyCellsSnapshot` / `addPineIndicatorToCell` / `applyNativeIndicators` restores native or per-cell indicators without enforcing `handle.setVisible(false)` after mount.
3. **Native Volume Overlay & Native Indicators**:
   - `getNativeIndicators()` (`chartSessionController.ts:3631`) reads `ind.visible !== undefined ? Boolean(ind.visible) : true`, while `applyNativeIndicators()` must guarantee `setVisible(false)` is applied **and** `syncCellVolumeHiddenState(targetCell, !entry.visible)` stays aligned with `showVolume` without overwriting user-hidden volume back to `true` on restore.
4. **Bulk Hide (`toggleAllStudiesVisibility`)**:
   - `chartStudyManager.ts:354` mutates `ind.visible = nextVisible` and `found.entry.visible = nextVisible`, but must also emit `onPersistableChange('indicator:visibility')` and update `onVolumeVisibilityChanged` when Volume is among mounted studies so bulk-hidden state persists cleanly.
   - Verify `Workspace Auto-Save Guard` (`computeWorkspaceFingerprint` in `src/lib/services/persistence/workspaceService.ts`) includes `visible` for **both** `indicators`, `nativeIndicators`, and per-cell `cells[].indicators` / `cells[].nativeIndicators` (object overload uses `normalizeWorkspace` + `stableStringify` — verify `normalizeWorkspace` does **not** strip `visible: false`!).

### Design Decisions (Locked)
- **Single Source of Truth**: Every visibility mutation — whether from Vela canvas legend (`chart.on('indicator:visibility', ev)`), *Unified Object Tree* (`LayersTab.svelte`), Native Volume Overlay toggle, or Bulk Hide (`Alt+Shift+H` / `toggleAllIndicatorsVisibility`) — must update **both** the Vela study handle (`handle.setVisible(v)`) **and** `indicatorRegistry` (`entry.visible = v`), then emit `onPersistableChange('indicator:visibility')`.
- **Deterministic Post-Mount Visibility Application**: Never rely on `find(a => a.title === ind.title)` + `toggleIndicatorVisibility` during restore. Instead, pass `visible` directly into `addPineIndicator` / `addPineIndicatorToCell` / `applyNativeIndicators` and apply `setVisible(false)` on the **returned handle instance** immediately upon mount (and store `visible` on its `indicatorRegistry` entry).

### File-by-File Implementation Steps

1. **`src/lib/services/indicatorRegistry.ts`**
   - Add explicit `setVisibility(id: string, visible: boolean, syncAllCells = true): boolean` alongside `toggleVisibility(id, syncAllCells)`.
   - Ensure `syncHandleVisibilityFromLive(handleOrId: any, visible: boolean)` can reconcile `entry.visible` when Vela fires `indicator:visibility` directly from the canvas legend.

2. **`src/lib/services/chartSessionController.ts`**
   - **Legend Event Sync (~line 2005)**:
     - Update `chart.on('indicator:visibility', (ev?: any) => { ... })` to inspect `ev?.id` / `ev?.visible` (and fallback-scan `chart.indicators()` if payload omits `visible`), call `this.studyManager.syncExternalVisibility(cell, ev, this.syncConfig.indicators !== false)`, then call `this.notifyActiveIndicators()` and `this.emitPersistableChange('indicator:visibility')`.
   - **Restore Pipeline (~line 5018 & `applyCellsSnapshot`)**:
     - Pass `ind.visible !== false` directly to `addPineIndicator(...)` / `addPineIndicatorToCell(...)` so the newly created handle immediately receives `handle.setVisible(false)` when `ind.visible === false`, eliminating title-collision bugs and race conditions.
     - Verify `applyNativeIndicators` applies `handle.setVisible(Boolean(entry.visible))` for every restored native study (including Volume) and does not re-enable visibility during subsequent theme/config updates.
   - **Snapshot Capture (`captureWorkspaceSnapshot`, `getCellIndicators`, `getNativeIndicators`)**:
     - Ensure `visible` is always explicitly serialized as boolean (`visible: Boolean(...)`, never dropped when `false`).
     - When `ind.visible` is read from Vela handles, prefer the live handle boolean when available, falling back to `reg?.visible ?? true`.

3. **`src/lib/services/chartStudyManager.ts`**
   - Add `syncExternalVisibility(cell, ev, syncAllCells)` to keep `indicatorRegistry` and follower cells in lockstep when a user clicks the eye icon directly on Vela's legend.
   - In `toggleAllStudiesVisibility(cell)`:
     - Call `handle.setVisible(nextVisible)` (not just property assignment `ind.visible = nextVisible`, since Vela handles expose `setVisible()`).
     - Sync `entry.visible = nextVisible` in `indicatorRegistry`.
     - Fire `this.hooks.onStudiesChanged?.()` and `this.hooks.onPersistableChange?.('indicator:visibility')`.

4. **`src/lib/services/persistence/workspaceSchema.ts` (and `workspaceService.ts`)**
   - Audit `normalizeWorkspace()` / `normalizeCell()` to confirm `visible: false` is preserved verbatim on:
     - `workspace.indicators[].visible`
     - `workspace.nativeIndicators[].visible`
     - `workspace.cells[].indicators[].visible`
     - `workspace.cells[].nativeIndicators[].visible`
   - Confirm `computeWorkspaceFingerprint(workspace)` produces a **different** fingerprint when any single indicator flips `visible: true -> false` so `Workspace Auto-Save Guard` always schedules a SQLite write.

### Verification & Regression Tests (Track B)
- Create `tests/indicatorVisibilityWorkspacePersistence.test.ts` covering:
  1. Hiding a Pine indicator via `toggleIndicatorVisibility` (Unified Object Tree path) -> fingerprint changes -> saved -> restored with `visible: false`.
  2. Hiding a Pine indicator via Vela's `chart.emit('indicator:visibility', { id, visible: false })` (canvas legend eye icon path) -> `indicatorRegistry` updates -> saved -> restored with `visible: false`.
  3. Two Pine indicators with identical titles (e.g., two `EMA` instances), one visible and one hidden -> restored with exact per-instance visibility.
  4. Hiding a Native indicator (e.g., Volume / Native Volume Overlay) -> saved -> restored hidden without re-appearing.
  5. Bulk hide (`toggleAllIndicatorsVisibility`) -> saved -> restored with all studies hidden.
  6. Multi-cell workspace with `syncConfig.indicators = false` where Cell 0 hides an indicator and Cell 1 keeps it visible -> restored independently per cell.

---

## Track C: Unified Bitunix Dynamic Live Catalog (Futures TradFi/Coin-M + Spot USDC)

### Problem Statement & Verified Root Causes
1. `src/lib/services/market/adapters/bitunixAdapter.ts` (`searchSymbols`, lines 101–130) only loops through the hardcoded `VERIFIED_CRYPTO_ASSETS` array and appends `USDT.P`. It **never** queries Bitunix's live trading pairs catalog.
2. `src/lib/services/bitunixProvider.ts`:
   - `normalizeBitunixSymbol()` (lines 155–163) forcibly appends `USDT` if a symbol does not end with `USDT` — breaking non-USDT quotes (like `USDC` or Coin-M contracts).
   - Only talks to `https://fapi.bitunix.com` (Futures), with zero support for Bitunix Spot (`https://openapi.bitunix.com`).
3. **Verified Bitunix Public OpenAPI Capabilities**:
   - **Bitunix Futures (`https://fapi.bitunix.com`)**:
     - `GET /api/v1/futures/market/trading_pairs` — returns all 780+ active contracts (`symbol`, `base`, `quote`, `basePrecision`, `quotePrecision`, `symbolStatus`, `maxLeverage`), including Crypto USDT-M, Coin-M, and **TradFi perpetuals** (metals such as `XAUUSDT`, `XAGUSDT`, energy, US stocks such as `NVDAUSDT`/`METAUSDT`, ETFs `QQQUSDT`/`SPYUSDT`).
     - `GET /api/v1/futures/market/tickers` — batch 24h tickers for all futures symbols.
     - `GET /api/v1/futures/market/kline` — historical candles (max 200/page) + WS `wss://fapi.bitunix.com/public/`.
   - **Bitunix Spot (`https://openapi.bitunix.com`)**:
     - `GET /api/spot/v1/common/coin_pair/list` — returns all spot trading pairs (`base`, `quote`, `basePrecision`, `quotePrecision`, `isOpen`, `isShow`, `tradeArea`) including **`USDC`** pairs (e.g., `BTCUSDC`, `ETHUSDC`, `SOLUSDC`) and `USDT` spot pairs.
     - `GET /api/spot/v1/market/kline/history` — historical spot klines (`symbol`, `interval`: `1,3,5,15,30,60,120,240,360,720,D,W,M`, `endTime` in seconds, `limit` up to 500).
     - `GET /api/spot/v1/market/kline` & `GET /api/spot/v1/market/last_price` — latest forming bar & spot price (plus Spot public WS for live updates, with REST polling fallback via `streamHealthGuard.ts`).

### Design Decisions (Locked)
- **Single Unified `bitunix` Provider ID**: Mirror `Binance` and `Bybit` in `trawangan` — keep `providerId = 'bitunix'` as a single exchange filter in `SymbolSearchModal` and Watchlist:
  - Symbols ending with `.P` (e.g., `BTCUSDT.P`, `XAUUSDT.P`, `NVDAUSDT.P`) route to **Bitunix Futures** (`fapi.bitunix.com`).
  - Symbols **without** `.P` (e.g., `BTCUSDC`, `BTCUSDT`, `ETHUSDC`) route to **Bitunix Spot** (`openapi.bitunix.com`).
- **Dynamic Live Catalog with Stale-While-Revalidate Cache**:
  - Introduce `BitunixCatalogService` (in `src/lib/services/market/bitunixCatalogService.ts`) that fetches both Futures (`/api/v1/futures/market/trading_pairs`) and Spot (`/api/spot/v1/common/coin_pair/list`) catalogs in parallel, filters out `STOP`/closed pairs (`symbolStatus === 'OPEN'` for Futures, `isOpen === '1'` / truthy for Spot), classifies TradFi contracts (Metals/Commodities, US Stocks/ETFs, Forex/Indices) via heuristic + symbol metadata, and caches in memory (TTL 15 min) + optional fallback to `VERIFIED_CRYPTO_ASSETS` if offline.
- **Zero-Forced-USDT Normalization**:
  - Update `normalizeBitunixSymbol(ticker)` to preserve explicit known quotes (`USDT`, `USDC`, `USD`, `BTC`, `ETH`, `EUR`, etc.) instead of blindly appending `USDT`. Only default to `USDT` when a bare base symbol (e.g., `BTC`) has no recognizable quote suffix.
- **Venue Capability & Precision**:
  - Propagate `quotePrecision` from the live catalog into `SymbolInfo.pricePrecision` / `pricescale` so TradFi stocks (`NVDAUSDT.P`, 2 decimals), Gold (`XAUUSDT.P`, 2 decimals), and low-cap memecoins render with exact exchange tick sizes (respecting **Tick-Aligned Price Guard**).

### File-by-File Implementation Steps

1. **`src/lib/services/market/bitunixCatalogService.ts` (New)**
   - Define `BitunixCatalogItem`:
     ```ts
     export interface BitunixCatalogItem {
       symbol: string;         // Canonical trawangan symbol: 'XAUUSDT.P' (futures) or 'BTCUSDC' (spot)
       exchangeSymbol: string; // Raw Bitunix API symbol: 'XAUUSDT' or 'BTCUSDC'
       market: 'futures' | 'spot';
       assetClass: 'crypto' | 'tradfi';
       baseAsset: string;
       quoteAsset: string;
       displayName: string;
       pricePrecision: number;
       volumePrecision: number;
       maxLeverage?: number;
       tradeArea?: string;
     }
     ```
   - Implement `fetchFuturesCatalog()` (`fapi.bitunix.com/api/v1/futures/market/trading_pairs`) and `fetchSpotCatalog()` (`openapi.bitunix.com/api/spot/v1/common/coin_pair/list`) using `universalFetch` with 6s timeout and deduplicated in-flight promises.
   - Classify `assetClass: 'tradfi'` for known metals/commodities (`XAU`, `XAG`, `WTI`, `USOIL`, `UKOIL`, `NATGAS`, `COPPER`), US equities/ETFs (`NVDA`, `AAPL`, `TSLA`, `META`, `MSFT`, `AMZN`, `GOOGL`, `QQQ`, `SPY`, `MSTR`, `COIN`, etc.), or Bitunix `tradeArea` tags when present.
   - Provide `search(query, filterType)` with fast prefix/contains ranking (exact symbol match > base match > quote match > displayName match).

2. **`src/lib/services/bitunixProvider.ts`**
   - Refactor `normalizeBitunixSymbol(ticker)` to detect market type (`isBitunixPerpSymbol(ticker)` -> ends with `.P` or known futures-only alias) and preserve quote currencies (`USDC`, `USDT`, `USD`, `BTC`, `ETH`).
   - Add **Bitunix Spot REST & Live Stream path** inside `BitunixProvider` (or cleanly delegate to a helper `bitunixSpotTransport.ts` to keep files modular):
     - Spot timeframe mapper: `1m -> '1'`, `5m -> '5'`, `15m -> '15'`, `30m -> '30'`, `1h -> '60'`, `2h -> '120'`, `4h -> '240'`, `6h -> '360'`, `12h -> '720'`, `1D -> 'D'`, `1W -> 'W'`, `1M -> 'M'`.
     - Spot `getBars`: paginate backward via `GET https://openapi.bitunix.com/api/spot/v1/market/kline/history?symbol=...&interval=...&endTime=...&limit=500`, parse ISO8601 `ts` safely to Unix seconds/ms, and merge forming candle from `/api/spot/v1/market/kline` or `/api/spot/v1/market/last_price`.
     - Spot `subscribe`: use Spot public WebSocket (`market.kline`) with automatic REST polling fallback via `createPollingSubscription` (`streamHealthGuard.ts`) if WS disconnects.
   - Update `getSymbolInfo(ticker)` to look up `pricePrecision` from `BitunixCatalogService` (falling back to adaptive precision).
   - Update `info().description` from `'Bitunix Futures (USDT-margined Perpetuals)'` to `'Bitunix (Futures, TradFi Perpetuals & Spot)'`.

3. **`src/lib/services/market/adapters/bitunixAdapter.ts`**
   - Update `name` to `'Bitunix (Futures & Spot)'`.
   - Route `fetchCandles(symbol, interval, limit)` through `BitunixProvider` (which now seamlessly handles both `.P` Futures and Spot symbols).
   - Update `fetchBatchTickers(symbols)`:
     - Partition requested symbols into `futuresSymbols` (ending in `.P`) and `spotSymbols` (no `.P`).
     - Fetch Futures batch from `fapi.bitunix.com/api/v1/futures/market/tickers`.
     - Fetch Spot prices via `openapi.bitunix.com/api/spot/v1/market/last_price` (batched/throttled with concurrency limit for watchlist symbols).
   - Update `searchSymbols(query, filterType)` to query `BitunixCatalogService` instead of the static `VERIFIED_CRYPTO_ASSETS` loop, returning both `type: 'perp'` (`provider: 'Bitunix Futures'` / `'Bitunix TradFi'`) and `type: 'spot'` (`provider: 'Bitunix Spot'`).

4. **`src/lib/services/instrumentIdentity.ts` & `src/lib/services/market/symbolSearchService.ts`**
   - In `instrumentIdentity.ts`:
     - Remove the forced `.P` assumption on `providerId === 'bitunix'` (line 780) so Bitunix Spot symbols (`BTCUSDC`, `BTCUSDT`) keep `isPerp: false` while `.P` symbols (`BTCUSDT.P`, `XAUUSDT.P`) keep `isPerp: true`.
   - In `symbolSearchService.ts`:
     - Allow Bitunix dynamic candidates for `USDC` (Spot) and `USDT` (both Spot and Perp), as well as TradFi queries (`XAU`, `GOLD`, `NVDA`, `SPY`, `QQQ`) when `exchange === 'all' || exchange === 'bitunix'`.
   - In `src/lib/services/market/derivativesTelemetryService.ts`:
     - Guard `isPerpetualInstrument(symbol, 'bitunix')` to return `true` **only** when `symbol` ends with `.P` (not for Bitunix Spot pairs like `BTCUSDC`).
   - In `src/lib/components/settings/FeedTab.svelte`:
     - Update Bitunix preset card description to reflect Futures, TradFi Perpetuals, and Spot support.

### Verification & Regression Tests (Track C)
- Add `tests/bitunixFullCatalogAndSpot.test.ts`:
  1. `normalizeBitunixSymbol`: preserves `BTCUSDC` (Spot), `XAUUSDT.P` -> `XAUUSDT` (Futures), `NVDAUSDT.P` -> `NVDAUSDT` (Futures), `BITUNIX:ETH/USDC` -> `ETHUSDC`.
  2. `BitunixCatalogService`: parses mocked Futures `/trading_pairs` (Crypto + TradFi `XAUUSDT`, `NVDAUSDT`) and Spot `/coin_pair/list` (`BTCUSDC`, `ETHUSDC`), filters out `STOP`/`isOpen=0` entries, and classifies `tradfi` vs `crypto`.
  3. `BitunixProvider`: routes `.P` to `fapi.bitunix.com` and non-`.P` to `openapi.bitunix.com/api/spot/v1/market/kline/history` with correct interval mapping (`1h -> 60`, `1D -> D`) and ISO8601 timestamp parsing.
  4. `BitunixAdapter.fetchBatchTickers`: splits mixed watchlist (`['BTCUSDT.P', 'XAUUSDT.P', 'BTCUSDC']`) without cross-contaminating Futures and Spot tickers.
  5. `derivativesTelemetryService`: skips funding/OI polling for Bitunix Spot (`BTCUSDC`) while keeping it active for Bitunix Futures (`BTCUSDT.P`, `XAUUSDT.P`).

---

## Suggested Execution Order
1. **Track A** (Favorites Bar shortcut + audit) — smallest blast radius, immediate UX win.
2. **Track B** (Indicator visibility workspace persistence) — self-contained controller + persistence fix with high regression coverage.
3. **Track C** (Bitunix dynamic live catalog + Spot/TradFi) — touches provider, adapter, and search identity; test thoroughly with `npm test` after each sub-step.
