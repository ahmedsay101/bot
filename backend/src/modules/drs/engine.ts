import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import Decimal from 'decimal.js';
import type { PrismaClient } from '@prisma/client';
import type { BinanceClient } from '../binance/client';
import type { WebSocketManager } from '../websocket/manager';
import type { KlineUpdate, OrderUpdate, SymbolInfo, Ticker24h } from '../../types';
import { config } from '../../config';
import { createContextLogger } from '../logger';
import { ResistanceDetectionService } from '../resistance/service';
import { actionableResistanceLevels } from '../resistance/detect';
import type { DetectedResistanceLevel } from '../resistance/types';
import { RESISTANCE_ALGORITHM_VERSION } from '../resistance/types';
import { percentDistance, rankPotentialPositions, rankUsdtGainers } from './ranking';
import { drsOrderMode, type DrsOrderRole } from './positionMode';
import { sizeShortLimit, calcShortSl, calcShortTp, normalizeSellPrice } from './sizing';
import { classifyBinanceError, isRetryableErrorClass, preTradeValidate } from './validation';
import { BinanceApiError } from '../binance/client';

const log = createContextLogger('DrsEngine');

const OCCUPYING = new Set([
  'ORDER_SUBMITTING',
  'PENDING',
  'PARTIALLY_FILLED',
  'FILLED',
  'PROTECTED',
  'UNPROTECTED',
  'CLOSING',
]);

export interface DrsSnapshot {
  type: 'DRS_SNAPSHOT';
  strategy: string;
  status: string;
  tradingEnabled: boolean;
  tradingMode: string;
  lastScanAt: string | null;
  lastReconcileAt: string | null;
  errorMessage: string | null;
  hedgeMode: boolean;
  positionMode: 'HEDGE' | 'ONE_WAY';
  account: {
    walletBalance: string;
    equity: string;
    availableBalance: string;
    unrealizedPnl: string;
    realizedPnl: string;
    fees: string;
    funding: string;
    netPnl: string;
  };
  capacity: {
    maxActive: number;
    occupied: number;
    pendingReservations: number;
    openPositions: number;
    potentialCount: number;
  };
  topGainers: Array<{
    rank: number;
    symbol: string;
    lastPrice: string;
    priceChangePercent: string;
    resistanceCount: number;
    potentialCount: number;
    hasActive: boolean;
  }>;
  resistances: DetectedResistanceLevel[];
  belowThreshold: DetectedResistanceLevel[];
  potentials: Array<Record<string, unknown>>;
  positions: Array<Record<string, unknown>>;
  exclusions: Array<Record<string, unknown>>;
}

export class DailyResistanceShortEngine extends EventEmitter {
  private running = false;
  private scanTimer: NodeJS.Timeout | null = null;
  private scanInFlight = false;
  private reconciled = false;
  private symbols = new Map<string, SymbolInfo>();
  private marks = new Map<string, string>();
  private tickers: Ticker24h[] = [];
  private rankingSig = '';
  private lastTickerPersistAt = 0;
  private lastTickerBroadcastAt = 0;
  private belowBySymbol = new Map<string, DetectedResistanceLevel[]>();
  private lastScanAt: Date | null = null;
  private lastReconcileAt: Date | null = null;
  private errorMessage: string | null = null;
  private status = 'STOPPED';
  private readonly detector: ResistanceDetectionService;

  constructor(
    private readonly db: PrismaClient,
    private readonly binance: BinanceClient,
    private readonly ws: WebSocketManager,
  ) {
    super();
    this.detector = new ResistanceDetectionService({ binance, db });
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.status = 'STARTING';
    await this.db.drsEngineLock.upsert({
      where: { id: 'drs_lock' },
      create: { id: 'drs_lock', version: 0 },
      update: {},
    });
    await this.db.drsStrategyState.upsert({
      where: { id: 'drs_singleton' },
      create: { id: 'drs_singleton', enabled: config.drs.tradingEnabled, status: 'STARTING' },
      update: { enabled: config.drs.tradingEnabled, status: 'STARTING' },
    });
    try {
      const info = await this.binance.getExchangeInfo();
      this.symbols = new Map(info.map((s) => [s.symbol, s]));
    } catch (err) {
      log.warn('DRS exchangeInfo failed at start', { error: String(err) });
    }
    await this.reconcile();
    this.status = config.drs.tradingEnabled ? 'RUNNING' : 'PAUSED';
    await this.persistState();
    try {
      await this.ws.subscribeAllTickers();
    } catch (err) {
      log.warn('[DRS] !ticker@arr subscribe failed — REST ranking remains as fallback', { error: String(err) });
    }
    await this.scan();
    this.scanTimer = setInterval(() => {
      void this.scan();
    }, config.drs.scanIntervalMs);
    log.info('[DRS] ENGINE_STARTED', {
      tradingEnabled: config.drs.tradingEnabled,
      maxActive: config.drs.maxActivePositions,
    });
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.scanTimer != null) clearInterval(this.scanTimer);
    this.scanTimer = null;
    this.status = 'STOPPED';
    await this.persistState();
  }

  onMarkPrice(symbol: string, price: string): void {
    this.marks.set(symbol, price);
    if (config.trading.mode === 'SIMULATION') {
      void this.trySimFills(symbol, price);
    }
  }

  async onTicker24h(tickers: Ticker24h[]): Promise<void> {
    if (!this.running) return;
    this.tickers = rankUsdtGainers(tickers);
    const top = this.tickers.slice(0, config.drs.topGainersCount);
    const sig = top.map((t) => t.symbol).join(',');
    const now = Date.now();
    if (sig !== this.rankingSig) {
      const prev = new Set(this.rankingSig === '' ? [] : this.rankingSig.split(','));
      await this.persistTopGainers(top);
      if (!this.scanInFlight) {
        await this.pruneStaleSymbols(top.map((t) => t.symbol));
        for (let i = 0; i < top.length; i++) {
          if (!prev.has(top[i].symbol)) {
            await this.detectAndPersistSymbol(top[i], i + 1);
          }
        }
      }
      this.broadcast();
      return;
    }
    if (now - this.lastTickerPersistAt >= 2000) {
      this.lastTickerPersistAt = now;
      for (const t of top) {
        this.marks.set(t.symbol, t.lastPrice);
        await this.db.drsTopGainer.updateMany({
          where: { symbol: t.symbol },
          data: { lastPrice: t.lastPrice, priceChangePercent: t.priceChangePercent },
        });
      }
    }
    if (now - this.lastTickerBroadcastAt >= 1000) {
      this.lastTickerBroadcastAt = now;
      this.broadcast();
    }
  }

  async onKline(k: KlineUpdate): Promise<void> {
    if (!this.running || this.scanInFlight || !k.isClosed || k.interval !== '1d') return;
    const ranked = this.tickers.length > 0 ? rankUsdtGainers(this.tickers) : [];
    const idx = ranked.findIndex((t) => t.symbol === k.symbol);
    const ticker: Ticker24h = idx >= 0
      ? ranked[idx]
      : {
          symbol: k.symbol,
          priceChangePercent: '0',
          lastPrice: k.close,
          volume: k.volume,
          quoteVolume: '0',
          openPrice: k.open,
          highPrice: k.high,
          lowPrice: k.low,
          count: 0,
        };
    this.marks.set(k.symbol, k.close);
    await this.detectAndPersistSymbol(ticker, idx >= 0 ? idx + 1 : 99);
    this.broadcast();
  }

  async onOrderUpdate(update: OrderUpdate): Promise<void> {
    if (!update.clientOrderId.startsWith('drs-')) return;
    const order = await this.db.drsOrder.findUnique({ where: { clientOrderId: update.clientOrderId } });
    if (order == null) return;
    await this.db.drsOrder.update({
      where: { clientOrderId: update.clientOrderId },
      data: {
        status: update.status,
        filledQuantity: update.filledQuantity,
        avgFillPrice: update.avgFillPrice,
        exchangeOrderId: update.exchangeOrderId ?? order.exchangeOrderId,
        filledAt: update.status === 'FILLED' ? new Date() : order.filledAt,
      },
    });
    const pos = await this.db.drsPosition.findUnique({ where: { id: order.positionId } });
    if (pos == null) return;
    if (order.role === 'ENTRY') {
      await this.applyEntryFill(pos.id, update);
    } else if (order.role === 'SL' && (update.status === 'FILLED' || update.status === 'PARTIALLY_FILLED')) {
      await this.applyProtectiveFill(pos.id, 'SL', update);
    } else if (order.role === 'TP' && (update.status === 'FILLED' || update.status === 'PARTIALLY_FILLED')) {
      await this.applyProtectiveFill(pos.id, 'TP', update);
    }
    this.broadcast();
  }

  async getSnapshot(): Promise<DrsSnapshot> {
    const [gainers, resistances, potentials, positions, exclusions, account] = await Promise.all([
      this.db.drsTopGainer.findMany({ orderBy: { rank: 'asc' } }),
      this.db.drsResistanceLevel.findMany({ orderBy: { score: 'desc' } }),
      this.db.drsPotentialPosition.findMany(),
      this.db.drsPosition.findMany({
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { orders: { orderBy: { createdAt: 'asc' } } },
      }),
      this.db.drsExclusion.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      this.loadAccount(),
    ]);
    const ranked = rankPotentialPositions(
      potentials.map((p) => ({
        id: p.id,
        symbol: p.symbol,
        gainerRank: p.gainerRank,
        entryPrice: p.entryPrice,
        currentPrice: p.currentPrice,
        distancePct: p.distancePct,
      })),
    );
    const potentialById = new Map(potentials.map((p) => [p.id, p]));
    const sortedPotentials = ranked.map((r) => potentialById.get(r.id)!);
    const occupied = positions.filter((p) => OCCUPYING.has(p.status));
    const pending = occupied.filter((p) => p.status === 'PENDING' || p.status === 'ORDER_SUBMITTING' || p.status === 'PARTIALLY_FILLED');
    const open = occupied.filter((p) => p.status === 'PROTECTED' || p.status === 'FILLED' || p.status === 'UNPROTECTED' || p.status === 'CLOSING');

    return {
      type: 'DRS_SNAPSHOT',
      strategy: config.drs.strategyName,
      status: this.status,
      tradingEnabled: config.drs.tradingEnabled,
      tradingMode: config.trading.mode,
      lastScanAt: this.lastScanAt?.toISOString() ?? null,
      lastReconcileAt: this.lastReconcileAt?.toISOString() ?? null,
      errorMessage: this.errorMessage,
      hedgeMode: this.binance.hedgeModeEnabled,
      positionMode: this.binance.hedgeModeEnabled ? 'HEDGE' : 'ONE_WAY',
      account,
      capacity: {
        maxActive: config.drs.maxActivePositions,
        occupied: occupied.length,
        pendingReservations: pending.length,
        openPositions: open.length,
        potentialCount: potentials.filter((p) => p.status === 'POTENTIAL' || p.status === 'NON_ACTIONABLE').length,
      },
      topGainers: gainers.map((g) => ({
        rank: g.rank,
        symbol: g.symbol,
        lastPrice: g.lastPrice,
        priceChangePercent: g.priceChangePercent,
        resistanceCount: resistances.filter((r) => r.symbol === g.symbol && r.status === 'VALID').length,
        potentialCount: potentials.filter((p) => p.symbol === g.symbol).length,
        hasActive: occupied.some((p) => p.symbol === g.symbol),
      })),
      belowThreshold: [...this.belowBySymbol.values()].flat(),
      resistances: resistances.map((r) => ({
        id: r.id,
        fingerprint: r.fingerprint,
        symbol: r.symbol,
        timeframe: r.timeframe,
        zoneLower: r.zoneLower,
        zoneUpper: r.zoneUpper,
        representativePrice: r.representativePrice,
        score: r.score,
        scoreBreakdown: JSON.parse(r.scoreBreakdownJson),
        touchCount: r.touchCount,
        independentTouches: r.independentTouches,
        touches: JSON.parse(r.touchesJson),
        firstDetectedAt: r.firstDetectedAt.getTime(),
        lastTouchAt: r.lastTouchAt.getTime(),
        status: r.status as DetectedResistanceLevel['status'],
        permanentlyExcluded: r.permanentlyExcluded,
        currentPrice: r.currentPrice,
        distanceAbs: new Decimal(r.representativePrice).minus(r.currentPrice).toFixed(),
        distancePct: r.distancePct,
        detectedAt: r.detectedAt.getTime(),
        algorithmVersion: r.algorithmVersion,
      })),
      potentials: sortedPotentials.map((p, i) => ({ ...p, priority: i + 1 })),
      positions,
      exclusions,
    };
  }

  private async persistState(): Promise<void> {
    await this.db.drsStrategyState.upsert({
      where: { id: 'drs_singleton' },
      create: {
        id: 'drs_singleton',
        enabled: config.drs.tradingEnabled,
        status: this.status,
        lastScanAt: this.lastScanAt,
        lastReconcileAt: this.lastReconcileAt,
        errorMessage: this.errorMessage,
      },
      update: {
        enabled: config.drs.tradingEnabled,
        status: this.status,
        lastScanAt: this.lastScanAt,
        lastReconcileAt: this.lastReconcileAt,
        errorMessage: this.errorMessage,
      },
    });
  }

  private async loadAccount() {
    const positions = await this.db.drsPosition.findMany();
    const realized = positions.reduce((a, p) => a.plus(p.realizedPnl), new Decimal(0));
    const unrealized = positions
      .filter((p) => OCCUPYING.has(p.status) && p.status !== 'PENDING' && p.status !== 'ORDER_SUBMITTING')
      .reduce((a, p) => a.plus(p.unrealizedPnl), new Decimal(0));
    const fees = positions.reduce((a, p) => a.plus(p.fees), new Decimal(0));
    const funding = positions.reduce((a, p) => a.plus(p.funding), new Decimal(0));
    if (config.trading.mode === 'LIVE') {
      try {
        const acc = await this.binance.getAccountInfo();
        return {
          walletBalance: acc.walletBalance,
          equity: acc.marginBalance,
          availableBalance: acc.availableBalance,
          unrealizedPnl: acc.unrealizedProfit,
          realizedPnl: realized.toFixed(8),
          fees: fees.toFixed(8),
          funding: funding.toFixed(8),
          netPnl: realized.plus(unrealized).toFixed(8),
        };
      } catch (err) {
        log.warn('DRS live account fetch failed', { error: String(err) });
      }
    }
    const equity = new Decimal(config.trading.initialCapital).plus(realized).plus(unrealized);
    return {
      walletBalance: new Decimal(config.trading.initialCapital).plus(realized).toFixed(8),
      equity: equity.toFixed(8),
      availableBalance: equity.toFixed(8),
      unrealizedPnl: unrealized.toFixed(8),
      realizedPnl: realized.toFixed(8),
      fees: fees.toFixed(8),
      funding: funding.toFixed(8),
      netPnl: realized.plus(unrealized).toFixed(8),
    };
  }

  private orderMode(role: DrsOrderRole) {
    return drsOrderMode(this.binance.hedgeModeEnabled, role);
  }

  private async persistTopGainers(top: Ticker24h[]): Promise<void> {
    await this.db.drsTopGainer.deleteMany({});
    for (let i = 0; i < top.length; i++) {
      const t = top[i];
      await this.db.drsTopGainer.create({
        data: {
          symbol: t.symbol,
          rank: i + 1,
          priceChangePercent: t.priceChangePercent,
          lastPrice: t.lastPrice,
        },
      });
      this.marks.set(t.symbol, t.lastPrice);
      await this.subscribeMarketData(t.symbol);
    }
    this.rankingSig = top.map((t) => t.symbol).join(',');
    this.lastTickerPersistAt = Date.now();
  }

  private async subscribeMarketData(symbol: string): Promise<void> {
    try {
      await this.ws.subscribeMarkPrice(symbol);
    } catch {
      /* already subscribed */
    }
    try {
      await this.ws.subscribeKline(symbol, '1d');
    } catch {
      /* already subscribed */
    }
  }

  private async pruneStaleSymbols(keep: string[]): Promise<void> {
    await this.db.drsResistanceLevel.deleteMany({
      where: { permanentlyExcluded: false, symbol: { notIn: keep } },
    });
    await this.db.drsPotentialPosition.deleteMany({
      where: {
        status: { in: ['POTENTIAL', 'NON_ACTIONABLE', 'REJECTED', 'HAS_POSITION'] },
        symbol: { notIn: keep },
      },
    });
    for (const symbol of this.belowBySymbol.keys()) {
      if (!keep.includes(symbol)) this.belowBySymbol.delete(symbol);
    }
  }

  private async detectAndPersistSymbol(t: Ticker24h, rank: number): Promise<void> {
    const detected = await this.detector.detect({
      symbol: t.symbol,
      timeframe: config.drs.resistanceTimeframe,
      lookbackDays: config.drs.resistanceLookbackDays,
      minScore: config.drs.resistanceMinScore,
      maxLevels: config.drs.resistanceMaxLevelsPerSymbol,
      minTouches: config.drs.resistanceMinTouches,
      atrTolerance: Number(config.drs.resistanceAtrTolerance),
      swingLeft: config.drs.swingLeft,
      swingRight: config.drs.swingRight,
      currentPrice: this.marks.get(t.symbol) ?? t.lastPrice,
    });
    this.belowBySymbol.set(t.symbol, detected.belowThreshold);
    await this.db.drsResistanceLevel.deleteMany({
      where: { symbol: t.symbol, permanentlyExcluded: false },
    });
    await this.db.drsPotentialPosition.deleteMany({
      where: {
        symbol: t.symbol,
        status: { in: ['POTENTIAL', 'NON_ACTIONABLE', 'REJECTED', 'HAS_POSITION'] },
      },
    });
    for (const lvl of detected.all) {
      await this.db.drsResistanceLevel.upsert({
        where: { symbol_fingerprint: { symbol: lvl.symbol, fingerprint: lvl.fingerprint } },
        create: this.levelRow(lvl),
        update: this.levelRow(lvl),
      });
    }
    const actionable = actionableResistanceLevels(detected);
    const info = this.symbols.get(t.symbol);
    const account = await this.loadAccount();
    const capitalBase = config.drs.positionSizingBase === 'BALANCE'
      ? account.walletBalance
      : account.equity;
    for (const lvl of detected.valid.concat(detected.all.filter((l) => l.status === 'VALID' && !actionable.includes(l)))) {
      if (lvl.permanentlyExcluded) continue;
      const above = new Decimal(lvl.representativePrice).gt(lvl.currentPrice);
      let sizingOk: {
        quantity: string;
        plannedNotional: string;
        estimatedMargin: string;
        takeProfitPrice: string;
        stopLossPrice: string;
        normalizedEntryPrice: string;
        rejected: boolean;
        rejectReason: string | null;
      } = {
        quantity: '0',
        plannedNotional: '0',
        estimatedMargin: '0',
        takeProfitPrice: '0',
        stopLossPrice: '0',
        normalizedEntryPrice: lvl.representativePrice,
        rejected: true,
        rejectReason: 'no symbol filters',
      };
      if (info != null) {
        sizingOk = sizeShortLimit({
          capitalBase,
          maxActivePositions: config.drs.maxActivePositions,
          leverage: config.drs.leverage,
          entryPrice: lvl.representativePrice,
          symbol: info,
          takeProfitPercent: config.drs.takeProfitPercent,
          stopLossPercent: config.drs.stopLossPercent,
        });
      }
      const existingLive = await this.db.drsPosition.findFirst({
        where: { fingerprint: lvl.fingerprint, symbol: lvl.symbol, status: { in: [...OCCUPYING] } },
      });
      await this.db.drsPotentialPosition.create({
        data: {
          symbol: lvl.symbol,
          gainerRank: rank,
          priceChangePercent: t.priceChangePercent,
          resistanceId: lvl.id,
          fingerprint: lvl.fingerprint,
          zoneLower: lvl.zoneLower,
          zoneUpper: lvl.zoneUpper,
          qualityScore: lvl.score,
          entryPrice: sizingOk.normalizedEntryPrice,
          currentPrice: lvl.currentPrice,
          distanceAbs: new Decimal(sizingOk.normalizedEntryPrice).minus(lvl.currentPrice).toFixed(),
          distancePct: percentDistance(sizingOk.normalizedEntryPrice, lvl.currentPrice),
          plannedQuantity: sizingOk.quantity,
          plannedNotional: sizingOk.plannedNotional,
          estimatedMargin: sizingOk.estimatedMargin,
          takeProfitPrice: sizingOk.takeProfitPrice,
          stopLossPrice: sizingOk.stopLossPrice,
          status: existingLive
            ? 'HAS_POSITION'
            : !above
              ? 'NON_ACTIONABLE'
              : sizingOk.rejected
                ? 'REJECTED'
                : 'POTENTIAL',
          rejectReason: sizingOk.rejected ? sizingOk.rejectReason : null,
        },
      });
    }
  }

  async scan(): Promise<void> {
    if (!this.running || this.scanInFlight) return;
    this.scanInFlight = true;
    try {
      const source = this.tickers.length > 0 ? this.tickers : await this.binance.get24hTickers();
      this.tickers = rankUsdtGainers(source);
      const top = this.tickers.slice(0, config.drs.topGainersCount);
      await this.persistTopGainers(top);

      await this.db.drsResistanceLevel.deleteMany({ where: { permanentlyExcluded: false } });
      await this.db.drsPotentialPosition.deleteMany({
        where: { status: { in: ['POTENTIAL', 'NON_ACTIONABLE', 'REJECTED', 'HAS_POSITION'] } },
      });
      this.belowBySymbol.clear();

      for (let i = 0; i < top.length; i++) {
        await this.detectAndPersistSymbol(top[i], i + 1);
      }

      this.lastScanAt = new Date();
      await this.persistState();
      if (this.reconciled && config.drs.tradingEnabled) {
        await this.submitAvailableSlots();
      }
      this.broadcast();
    } catch (err) {
      this.errorMessage = String(err);
      this.status = 'ERROR';
      log.error('[DRS] SCAN_FAILED', { error: String(err) });
      await this.persistState();
    } finally {
      this.scanInFlight = false;
    }
  }

  private levelRow(lvl: DetectedResistanceLevel) {
    return {
      id: lvl.id,
      fingerprint: lvl.fingerprint,
      symbol: lvl.symbol,
      timeframe: lvl.timeframe,
      zoneLower: lvl.zoneLower,
      zoneUpper: lvl.zoneUpper,
      representativePrice: lvl.representativePrice,
      score: lvl.score,
      scoreBreakdownJson: JSON.stringify(lvl.scoreBreakdown),
      touchCount: lvl.touchCount,
      independentTouches: lvl.independentTouches,
      touchesJson: JSON.stringify(lvl.touches),
      firstDetectedAt: new Date(lvl.firstDetectedAt),
      lastTouchAt: new Date(lvl.lastTouchAt),
      status: lvl.status,
      permanentlyExcluded: lvl.permanentlyExcluded,
      currentPrice: lvl.currentPrice,
      distancePct: lvl.distancePct,
      algorithmVersion: lvl.algorithmVersion,
      detectedAt: new Date(lvl.detectedAt),
    };
  }

  private async occupiedCount(): Promise<number> {
    return this.db.drsPosition.count({ where: { status: { in: [...OCCUPYING] } } });
  }

  private async submitAvailableSlots(): Promise<void> {
    if (!this.reconciled) return;
    const max = config.drs.maxActivePositions;
    let occupied = await this.occupiedCount();
    if (occupied >= max) return;

    const potentials = await this.db.drsPotentialPosition.findMany({ where: { status: 'POTENTIAL' } });
    const ranked = rankPotentialPositions(potentials);
    for (const cand of ranked) {
      occupied = await this.occupiedCount();
      if (occupied >= max) break;
      const excluded = await this.db.drsExclusion.findUnique({
        where: { symbol_fingerprint: { symbol: cand.symbol, fingerprint: cand.fingerprint } },
      });
      if (excluded != null) continue;
      const live = await this.db.drsPosition.findFirst({
        where: { fingerprint: cand.fingerprint, symbol: cand.symbol, status: { in: [...OCCUPYING] } },
      });
      if (live != null) continue;
      const mark = this.marks.get(cand.symbol) ?? cand.currentPrice;
      if (!new Decimal(cand.entryPrice).gt(mark)) continue;
      await this.submitEntry(cand.id);
    }
  }

  private async submitEntry(potentialId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.drsEngineLock.update({
        where: { id: 'drs_lock' },
        data: { version: { increment: 1 } },
      });
    });
    const occupied = await this.occupiedCount();
    if (occupied >= config.drs.maxActivePositions) return;
    const cand = await this.db.drsPotentialPosition.findUnique({ where: { id: potentialId } });
    if (cand == null || cand.status !== 'POTENTIAL') return;
    const info = this.symbols.get(cand.symbol);
    if (info == null) return;
    const check = preTradeValidate({
      symbol: info,
      side: 'SELL',
      type: 'LIMIT',
      price: cand.entryPrice,
      quantity: cand.plannedQuantity,
    });
    if (!check.ok) {
      await this.db.drsPotentialPosition.update({
        where: { id: cand.id },
        data: { status: 'REJECTED', rejectReason: check.reasons.join('; ') },
      });
      return;
    }

    const clientOrderId = `drs-e-${uuidv4().slice(0, 12)}`;
    const entryMode = this.orderMode('ENTRY');
    const pos = await this.db.drsPosition.create({
      data: {
        symbol: cand.symbol,
        resistanceId: cand.resistanceId,
        fingerprint: cand.fingerprint,
        status: 'ORDER_SUBMITTING',
        clientOrderId,
        entryPrice: cand.entryPrice,
        quantity: cand.plannedQuantity,
        leverage: config.drs.leverage,
        notional: cand.plannedNotional,
        margin: cand.estimatedMargin,
        takeProfitPrice: cand.takeProfitPrice,
        stopLossPrice: cand.stopLossPrice,
      },
    });
    await this.db.drsOrder.create({
      data: {
        positionId: pos.id,
        clientOrderId,
        symbol: cand.symbol,
        side: 'SELL',
        positionSide: entryMode.positionSide,
        type: 'LIMIT',
        role: 'ENTRY',
        quantity: cand.plannedQuantity,
        price: cand.entryPrice,
        status: 'PENDING',
      },
    });
    await this.db.drsPotentialPosition.update({
      where: { id: cand.id },
      data: { status: 'SUBMITTED' },
    });

    if (config.trading.mode !== 'LIVE') {
      await this.db.drsPosition.update({ where: { id: pos.id }, data: { status: 'PENDING' } });
      log.info('[DRS] SIM_ENTRY_PENDING', { symbol: cand.symbol, price: cand.entryPrice, clientOrderId });
      return;
    }

    try {
      await this.binance.setLeverage(cand.symbol, config.drs.leverage);
    } catch (err) {
      log.warn('[DRS] leverage set failed', { symbol: cand.symbol, error: String(err) });
    }
    try {
      await this.binance.testOrder({
        traderId: pos.id,
        clientOrderId,
        symbol: cand.symbol,
        side: 'SELL',
        type: 'LIMIT',
        role: 'SHORT',
        hedgeLevel: 0,
        quantity: cand.plannedQuantity,
        price: cand.entryPrice,
        positionSide: entryMode.positionSide,
        reduceOnly: entryMode.reduceOnly,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = err instanceof BinanceApiError ? err.code : undefined;
      await this.db.drsPosition.update({
        where: { id: pos.id },
        data: { status: 'REJECTED', errorMessage: msg },
      });
      await this.db.drsOrder.update({
        where: { clientOrderId },
        data: { status: 'REJECTED', errorCode: String(code ?? ''), errorMessage: msg },
      });
      log.error('[DRS] TEST_ORDER_FAILED', { symbol: cand.symbol, msg, class: classifyBinanceError(code, msg) });
      return;
    }
    try {
      const res = await this.binance.placeOrder({
        traderId: pos.id,
        clientOrderId,
        symbol: cand.symbol,
        side: 'SELL',
        type: 'LIMIT',
        role: 'SHORT',
        hedgeLevel: 0,
        quantity: cand.plannedQuantity,
        price: cand.entryPrice,
        positionSide: entryMode.positionSide,
        reduceOnly: entryMode.reduceOnly,
      });
      await this.db.drsPosition.update({
        where: { id: pos.id },
        data: { status: 'PENDING', exchangeOrderId: res.exchangeOrderId },
      });
      await this.db.drsOrder.update({
        where: { clientOrderId },
        data: { status: res.status, exchangeOrderId: res.exchangeOrderId },
      });
      log.info('[DRS] ENTRY_SUBMITTED', { symbol: cand.symbol, clientOrderId, exchangeOrderId: res.exchangeOrderId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = err instanceof BinanceApiError ? err.code : undefined;
      const klass = classifyBinanceError(code, msg);
      if (!isRetryableErrorClass(klass)) {
        await this.db.drsPosition.update({
          where: { id: pos.id },
          data: { status: 'ERROR', errorMessage: msg },
        });
      }
      log.error('[DRS] ENTRY_SUBMIT_FAILED', { symbol: cand.symbol, msg, klass, code });
    }
  }

  private async trySimFills(symbol: string, mark: string): Promise<void> {
    const pending = await this.db.drsPosition.findMany({
      where: { symbol, status: { in: ['PENDING', 'PARTIALLY_FILLED'] } },
    });
    for (const pos of pending) {
      if (new Decimal(mark).gte(pos.entryPrice)) {
        await this.applyEntryFill(pos.id, {
          clientOrderId: pos.clientOrderId,
          exchangeOrderId: pos.exchangeOrderId ?? `sim-${pos.clientOrderId}`,
          symbol,
          status: 'FILLED',
          filledQuantity: pos.quantity,
          avgFillPrice: pos.entryPrice,
          fee: '0',
          feeCurrency: 'USDT',
          timestamp: Date.now(),
        });
      }
    }
    const protectedPos = await this.db.drsPosition.findMany({
      where: { symbol, status: { in: ['PROTECTED', 'FILLED', 'UNPROTECTED'] } },
    });
    for (const pos of protectedPos) {
      const avg = pos.avgEntryPrice ?? pos.entryPrice;
      const qty = pos.filledQuantity === '0' ? pos.quantity : pos.filledQuantity;
      if (new Decimal(mark).lte(pos.takeProfitPrice)) {
        await this.closePosition(pos.id, 'TP', pos.takeProfitPrice, qty);
      } else if (new Decimal(mark).gte(pos.stopLossPrice)) {
        await this.closePosition(pos.id, 'SL', pos.stopLossPrice, qty, avg);
      } else {
        const u = new Decimal(avg).minus(mark).mul(qty);
        await this.db.drsPosition.update({ where: { id: pos.id }, data: { unrealizedPnl: u.toFixed(8) } });
      }
    }
  }

  private async applyEntryFill(positionId: string, update: OrderUpdate): Promise<void> {
    const pos = await this.db.drsPosition.findUnique({ where: { id: positionId } });
    if (pos == null) return;
    const filled = update.filledQuantity;
    const avg = update.avgFillPrice ?? pos.entryPrice;
    const info = this.symbols.get(pos.symbol);
    const tp = info
      ? sizeShortLimit({
          capitalBase: '1',
          maxActivePositions: 1,
          leverage: pos.leverage,
          entryPrice: avg,
          symbol: info,
          takeProfitPercent: config.drs.takeProfitPercent,
          stopLossPercent: config.drs.stopLossPercent,
        })
      : null;
    const tpPrice = tp?.takeProfitPrice ?? calcShortTp(avg, config.drs.takeProfitPercent).toFixed();
    const slPrice = tp?.stopLossPrice
      ?? (info != null
        ? normalizeSellPrice(calcShortSl(avg, config.drs.stopLossPercent), info)
        : calcShortSl(avg, config.drs.stopLossPercent).toFixed());
    const full = new Decimal(filled).gte(pos.quantity);
    await this.db.drsPosition.update({
      where: { id: positionId },
      data: {
        filledQuantity: filled,
        avgEntryPrice: avg,
        takeProfitPrice: tpPrice,
        stopLossPrice: slPrice,
        status: full ? 'FILLED' : 'PARTIALLY_FILLED',
        openedAt: pos.openedAt ?? new Date(),
        fees: new Decimal(pos.fees).plus(update.fee ?? '0').toFixed(8),
      },
    });
    await this.placeProtection(positionId);
  }

  private async placeProtection(positionId: string): Promise<void> {
    const pos = await this.db.drsPosition.findUnique({ where: { id: positionId } });
    if (pos == null) return;
    const qty = pos.filledQuantity === '0' ? pos.quantity : pos.filledQuantity;
    if (new Decimal(qty).lte(0)) return;
    const tpId = pos.tpClientOrderId ?? `drs-tp-${uuidv4().slice(0, 12)}`;
    const slId = pos.slClientOrderId ?? `drs-sl-${uuidv4().slice(0, 12)}`;

    if (config.trading.mode !== 'LIVE') {
      await this.db.drsPosition.update({
        where: { id: pos.id },
        data: { status: 'PROTECTED', tpClientOrderId: tpId, slClientOrderId: slId, tpStatus: 'PENDING', slStatus: 'PENDING', unprotected: false },
      });
      return;
    }

    let unprotected = false;
    const tpMode = this.orderMode('TP');
    const slMode = this.orderMode('SL');
    try {
      if (pos.tpClientOrderId != null) {
        try { await this.binance.cancelOrder(pos.symbol, pos.tpClientOrderId); } catch { /* */ }
      }
      if (pos.slClientOrderId != null) {
        try { await this.binance.cancelOrder(pos.symbol, pos.slClientOrderId); } catch { /* */ }
      }
      const tpRes = await this.binance.placeOrder({
        traderId: pos.id,
        clientOrderId: tpId,
        symbol: pos.symbol,
        side: 'BUY',
        type: 'TAKE_PROFIT_MARKET',
        role: 'SHORT',
        hedgeLevel: 0,
        quantity: qty,
        stopPrice: pos.takeProfitPrice,
        positionSide: tpMode.positionSide,
        reduceOnly: tpMode.reduceOnly,
      });
      const slRes = await this.binance.placeOrder({
        traderId: pos.id,
        clientOrderId: slId,
        symbol: pos.symbol,
        side: 'BUY',
        type: 'STOP_MARKET',
        role: 'SHORT',
        hedgeLevel: 0,
        quantity: qty,
        stopPrice: pos.stopLossPrice,
        positionSide: slMode.positionSide,
        reduceOnly: slMode.reduceOnly,
      });
      await this.db.drsOrder.createMany({
        data: [
          {
            positionId: pos.id,
            clientOrderId: tpId,
            exchangeOrderId: tpRes.exchangeOrderId,
            symbol: pos.symbol,
            side: 'BUY',
            positionSide: tpMode.positionSide,
            type: 'TAKE_PROFIT_MARKET',
            role: 'TP',
            quantity: qty,
            stopPrice: pos.takeProfitPrice,
            status: tpRes.status,
          },
          {
            positionId: pos.id,
            clientOrderId: slId,
            exchangeOrderId: slRes.exchangeOrderId,
            symbol: pos.symbol,
            side: 'BUY',
            positionSide: slMode.positionSide,
            type: 'STOP_MARKET',
            role: 'SL',
            quantity: qty,
            stopPrice: pos.stopLossPrice,
            status: slRes.status,
          },
        ],
      });
      await this.db.drsPosition.update({
        where: { id: pos.id },
        data: {
          status: 'PROTECTED',
          tpClientOrderId: tpId,
          slClientOrderId: slId,
          tpExchangeOrderId: tpRes.exchangeOrderId,
          slExchangeOrderId: slRes.exchangeOrderId,
          tpStatus: tpRes.status,
          slStatus: slRes.status,
          unprotected: false,
        },
      });
    } catch (err) {
      unprotected = true;
      await this.db.drsPosition.update({
        where: { id: pos.id },
        data: { status: 'UNPROTECTED', unprotected: true, errorMessage: String(err) },
      });
      log.error('[DRS] PROTECTION_FAILED', { positionId, error: String(err) });
    }
    void unprotected;
  }

  private async applyProtectiveFill(
    positionId: string,
    kind: 'TP' | 'SL',
    update: OrderUpdate,
  ): Promise<void> {
    const pos = await this.db.drsPosition.findUnique({ where: { id: positionId } });
    if (pos == null) return;
    const remaining = new Decimal(pos.filledQuantity).minus(update.filledQuantity);
    if (remaining.gt(0)) {
      await this.db.drsPosition.update({
        where: { id: pos.id },
        data: {
          filledQuantity: remaining.toFixed(8),
          status: 'CLOSING',
        },
      });
      return;
    }
    await this.closePosition(
      pos.id,
      kind,
      update.avgFillPrice ?? (kind === 'SL' ? pos.stopLossPrice : pos.takeProfitPrice),
      pos.filledQuantity,
      pos.avgEntryPrice ?? pos.entryPrice,
    );
  }

  private async closePosition(
    positionId: string,
    outcome: 'TP' | 'SL' | 'MANUAL',
    exitPrice: string,
    qty: string,
    avgEntry?: string,
  ): Promise<void> {
    const pos = await this.db.drsPosition.findUnique({ where: { id: positionId } });
    if (pos == null || pos.status === 'CLOSED') return;
    const entry = avgEntry ?? pos.avgEntryPrice ?? pos.entryPrice;
    const gross = new Decimal(entry).minus(exitPrice).mul(qty);
    await this.db.drsPosition.update({
      where: { id: pos.id },
      data: {
        status: 'CLOSED',
        outcome,
        realizedPnl: new Decimal(pos.realizedPnl).plus(gross).toFixed(8),
        unrealizedPnl: '0',
        closedAt: new Date(),
      },
    });
    if (config.trading.mode === 'LIVE') {
      if (pos.tpClientOrderId != null) {
        try { await this.binance.cancelOrder(pos.symbol, pos.tpClientOrderId); } catch { /* */ }
      }
      if (pos.slClientOrderId != null) {
        try { await this.binance.cancelOrder(pos.symbol, pos.slClientOrderId); } catch { /* */ }
      }
    }
    if (outcome === 'SL') {
      await this.permanentlyExclude(pos, exitPrice, qty, gross.toFixed(8));
    }
    if (config.drs.tradingEnabled) await this.submitAvailableSlots();
  }

  private async permanentlyExclude(
    pos: { id: string; symbol: string; resistanceId: string; fingerprint: string; clientOrderId: string; slClientOrderId: string | null },
    execPrice: string,
    qty: string,
    realizedPnl: string,
  ): Promise<void> {
    const lvl = await this.db.drsResistanceLevel.findFirst({
      where: { symbol: pos.symbol, fingerprint: pos.fingerprint },
    });
    await this.db.drsExclusion.upsert({
      where: { symbol_fingerprint: { symbol: pos.symbol, fingerprint: pos.fingerprint } },
      create: {
        resistanceId: pos.resistanceId,
        fingerprint: pos.fingerprint,
        symbol: pos.symbol,
        zoneLower: lvl?.zoneLower ?? '0',
        zoneUpper: lvl?.zoneUpper ?? '0',
        representativePrice: lvl?.representativePrice ?? '0',
        positionId: pos.id,
        entryOrderId: pos.clientOrderId,
        stopLossOrderId: pos.slClientOrderId,
        stopLossExecPrice: execPrice,
        stopLossExecutedAt: new Date(),
        closedQuantity: qty,
        realizedPnl,
        reason: 'BROKEN_RESISTANCE_STOP_LOSS',
        permanent: true,
        algorithmVersion: RESISTANCE_ALGORITHM_VERSION,
      },
      update: {},
    });
    await this.db.drsResistanceLevel.updateMany({
      where: { symbol: pos.symbol, fingerprint: pos.fingerprint },
      data: { permanentlyExcluded: true, status: 'EXCLUDED' },
    });
    await this.db.drsPotentialPosition.updateMany({
      where: { symbol: pos.symbol, fingerprint: pos.fingerprint },
      data: { status: 'EXCLUDED' },
    });
    log.info('[DRS] PERMANENT_EXCLUSION', { symbol: pos.symbol, fingerprint: pos.fingerprint, positionId: pos.id });
  }

  async reconcile(): Promise<void> {
    this.status = this.status === 'STOPPED' ? 'STARTING' : this.status;
    if (config.trading.mode === 'LIVE') {
      try {
        await this.binance.syncPositionMode();
      } catch (err) {
        log.warn('[DRS] position mode sync failed', { error: String(err) });
      }
      try {
        const open = await this.binance.getPositions();
        const ours = await this.db.drsPosition.findMany({ where: { status: { in: [...OCCUPYING] } } });
        for (const pos of ours) {
          const ex = open.find((p) => p.symbol === pos.symbol && p.side === 'SHORT');
          if (ex == null && (pos.status === 'PROTECTED' || pos.status === 'FILLED' || pos.status === 'UNPROTECTED')) {
            await this.db.drsPosition.update({
              where: { id: pos.id },
              data: { status: 'CLOSED', outcome: 'RECONCILED', closedAt: new Date(), unrealizedPnl: '0' },
            });
          }
        }
      } catch (err) {
        log.warn('[DRS] reconcile positions failed', { error: String(err) });
      }
    }
    this.reconciled = true;
    this.lastReconcileAt = new Date();
    this.errorMessage = null;
    if (this.status === 'STARTING') this.status = config.drs.tradingEnabled ? 'RUNNING' : 'PAUSED';
    await this.persistState();
    log.info('[DRS] RECONCILED');
  }

  private broadcast(): void {
    void this.getSnapshot()
      .then((snap) => this.emit('drsEvent', snap))
      .catch((err) => log.warn('DRS snapshot broadcast failed', { error: String(err) }));
  }
}
