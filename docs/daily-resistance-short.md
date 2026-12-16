# Daily Resistance SHORT strategy

Independent Binance USDⓈ-M Futures strategy. It does **not** share traders, orders, positions, or PnL with the directional grid.

Configuration uses **`DRS_*` environment variables** so existing `TAKE_PROFIT_PERCENT`, `LEVERAGE`, and `TOP_GAINERS_*` keys are unchanged.

## How to call the resistance engine

### Backend

```ts
import { ResistanceDetectionService } from './modules/resistance/service';

const result = await resistanceDetectionService.detect({
  symbol: 'ETHUSDT',
  timeframe: '1d',
  lookbackDays: 365,
  minScore: 75,
});
```

### CLI

```bash
cd backend
npm run resistance:detect -- --symbol ETHUSDT
npm run resistance:detect -- --symbol ETHUSDT --lookback 365 --minScore 75
```

Fetches real daily klines from Binance Futures, runs the detector, prints valid / excluded levels. Does not start the trading engine.

### HTTP

```
GET /api/resistance/ETHUSDT?timeframe=1d&lookback=365&minScore=75
GET /api/resistance/klines/ETHUSDT?limit=180
GET /api/resistance/snapshot
GET /api/drs/snapshot
POST /api/drs/scan
```

Response distinguishes `valid`, `broken`, `invalidated`, `excluded`, `belowThreshold`, and `actionable`. Permanently excluded levels and sub-threshold zones are never actionable. Ranking uses the live `!ticker@arr` stream with REST fallback. Daily `kline_1d` closes retrigger detection for that symbol.

## Resistance methodology (`drs-resistance-v1`)

1. Completed daily candles only (open daily candle is display-only).
2. Confirmed swing highs with 3 left / 3 right bars.
3. ATR(14) clustering: nearby highs within `DRS_RESISTANCE_ATR_TOLERANCE × ATR` form one zone.
4. Independent touches require a pullback and bar separation.
5. Invalidation: daily close above `zoneUpper + ATR × invalidationAtrMult`.
6. Score 0–100 (relative quality, **not** a probability):
   - touches (up to 28)
   - independence (up to 12)
   - rejection wick/drop (up to 20)
   - recency (up to 15)
   - historical height in the lookback range (up to 15)
   - intact bonus (10 if still valid)
7. Default `DRS_RESISTANCE_MIN_SCORE=75`. Zero levels is a valid outcome.

**Entry price rule:** representative price = median of clustered swing highs. LIMIT SELL is rounded **up** to `tickSize` so the submitted price is never below the intended resistance.

## Position sizing

```
CAPITAL_BASE          = equity (or wallet balance if DRS_POSITION_SIZING_BASE=BALANCE)
CAPITAL_PER_POSITION  = CAPITAL_BASE / DRS_MAX_ACTIVE_POSITIONS   # this is margin
POSITION_NOTIONAL     = CAPITAL_PER_POSITION * DRS_LEVERAGE       # leverage applied once
RAW_QUANTITY          = NOTIONAL / ENTRY_PRICE
```

Potential opportunities do **not** reserve capital. Only submitted/open positions reserve a slot.

Invariant: `occupied slots = pending entries + partial fills + open + closing ≤ MAX_ACTIVE_POSITIONS`.

## Permanent exclusion

When a SHORT from resistance R is confirmed closed by its stop-loss order, R is written to `DrsExclusion` and never generates another potential or entry. Matching uses fingerprint + zone IoU so slightly different rediscoveries cannot bypass the blacklist. TP, cancels, and manual closes do **not** exclude.

`RESET_DB_ON_START` does not delete `DrsExclusion`.

## Dashboard

Open **Daily SHORT** in the header (`/resistance`). Daily candlesticks overlay scored zones; click a position row for fills and TP/SL orders. Sub-threshold zones are listed as display-only. The original Grid dashboard is unchanged at `/`.

## Position mode

On startup the client reads `GET /fapi/v1/positionSide/dual`. Hedge Mode sends `positionSide=SHORT`. One-way Mode sends `positionSide=BOTH` and `reduceOnly` on TP/SL only.
