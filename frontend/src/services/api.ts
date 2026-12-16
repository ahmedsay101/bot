import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';

export const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 30000,
  headers: { 'Content-Type': 'application/json' },
});

apiClient.interceptors.response.use(
  (res) => res,
  (err: unknown) => {
    if (axios.isAxiosError(err)) {
      const message = (err.response?.data as { error?: string })?.error ?? err.message;
      return Promise.reject(new Error(message));
    }
    return Promise.reject(err);
  },
);

// Trader endpoints
export const tradersApi = {
  getAll: () => apiClient.get<ApiResponse<Trader[]>>('/traders'),
  getActive: () => apiClient.get<ApiResponse<TraderSummary[]>>('/traders/active'),
  getById: (id: string) => apiClient.get<ApiResponse<TraderDetail>>(`/traders/${id}`),
  pause: () => apiClient.post('/traders/pause'),
  resume: () => apiClient.post('/traders/resume'),
  emergencyStop: () => apiClient.post('/traders/emergency-stop'),
};

// Orders endpoints
export const ordersApi = {
  getAll: (params?: { traderId?: string; status?: string; symbol?: string }) =>
    apiClient.get<ApiResponse<Order[]>>('/orders', { params }),
  getById: (id: string) => apiClient.get<ApiResponse<Order>>(`/orders/${id}`),
};

// Statistics endpoints
export const statisticsApi = {
  getGlobal: () => apiClient.get<ApiResponse<GlobalStats>>('/statistics'),
  getSummary: () => apiClient.get<ApiResponse<StatsSummary>>('/statistics/summary'),
  getByTraderId: (id: string) => apiClient.get<ApiResponse<TraderStats>>(`/statistics/traders/${id}`),
};

// System endpoints
export const systemApi = {
  getHealth: () => apiClient.get<ApiResponse<SystemHealth>>('/system/health'),
  getLogs: (params?: { level?: string; limit?: number }) =>
    apiClient.get<ApiResponse<AppLog[]>>('/system/logs', { params }),
};

// Config endpoints
export const configApi = {
  get: () => apiClient.get<ApiResponse<Configuration>>('/config'),
  update: (data: Partial<Configuration>) => apiClient.patch<ApiResponse<Configuration>>('/config', data),
};

export const drsApi = {
  snapshot: () => apiClient.get<ApiResponse<DrsSnapshot>>('/drs/snapshot'),
  scan: () => apiClient.post<ApiResponse<DrsSnapshot>>('/drs/scan'),
  detect: (symbol: string, params?: { lookback?: number; minScore?: number }) =>
    apiClient.get<ApiResponse<unknown>>(`/resistance/${symbol}`, { params }),
  klines: (symbol: string, limit = 180) =>
    apiClient.get<ApiResponse<{ symbol: string; interval: string; candles: DailyKline[] }>>(
      `/resistance/klines/${symbol}`,
      { params: { limit } },
    ),
};

export interface DailyKline {
  openTime: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
  closeTime: number;
  isClosed: boolean;
}

export interface DrsSnapshot {
  type: string;
  strategy: string;
  status: string;
  tradingEnabled: boolean;
  tradingMode: string;
  lastScanAt: string | null;
  lastReconcileAt: string | null;
  errorMessage: string | null;
  hedgeMode?: boolean;
  positionMode?: 'HEDGE' | 'ONE_WAY';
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
  resistances: Array<Record<string, unknown>>;
  belowThreshold?: Array<Record<string, unknown>>;
  potentials: Array<Record<string, unknown>>;
  positions: Array<Record<string, unknown>>;
  exclusions: Array<Record<string, unknown>>;
}

// Types
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
}

export interface Trader {
  id: string;
  symbol: string;
  mode: string;
  status: string;
  leverage: number;
  marginMode: string;
  initialCapital: string;
  positionSize: string;
  entryPrice: string | null;
  tpPrice: string | null;
  slPrice: string | null;
  currentSide: 'LONG' | 'SHORT' | null;
  currentPositionNumber: number;
  realizedPnl: string;
  unrealizedPnl: string;
  startedAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TraderOrderView {
  clientOrderId: string;
  role: string;
  type: string;
  status: string;
  side: string;
  price: string | null;
  stopPrice: string | null;
  hedgeLevel: number;
  quantity: string;
}

export interface CurrentPositionView {
  number: number;
  side: 'LONG' | 'SHORT';
  capitalStep: number;
  stepAmount: string;
  positionNotional: string;
  entryPrice: string;
  quantity: string;
  tpPrice: string;
  slPrice?: string | null;
  unrealizedPnl: string;
  estimatedExitFee?: string;
  netUnrealizedPnl?: string;
  entryFee?: string;
  roiPercent: string;
  status: 'OPEN' | 'SUBMITTED';
}

export interface CapitalStepView {
  step: number;
  amount: string;
  isCurrent: boolean;
}

export interface CapitalProgressView {
  traderAllocatedAmount: string;
  totalSteps: number;
  capitalSteps: number;
  currentStep: number;
  currentStepAllocation: string;
  currentStepAmount: string;
  positionNotional: string;
  steps: CapitalStepView[];
  highestStepReached: number;
  lowestStepReached: number;
  stepIncreases: number;
  stepDecreases: number;
  stepResets: number;
  step1Trades: number;
  maxStepTrades: number;
}

export interface TraderLifecycleStats {
  startedAt: string | null;
  endsAt: string | null;
  remainingMs: number;
  runtimeMs: number;
  currentPositionNumber: number;
  positionsOpened: number;
  positionsClosed: number;
  winningPositions: number;
  losingPositions: number;
  takeProfits: number;
  stopLosses: number;
  longPositions: number;
  shortPositions: number;
  winRate: string;
  grossRealizedPnl?: string;
  totalFees: string;
  netRealizedPnl?: string;
  currentStep: number;
  highestStepReached: number;
  lowestStepReached: number;
  stepIncreases: number;
  stepDecreases: number;
  stepResets: number;
  step1Trades: number;
  maxStepTrades: number;
}

export interface PositionTimelineEntry {
  number: number;
  side: 'LONG' | 'SHORT';
  capitalStep: number;
  stepAmount: string;
  entryPrice: string;
  exitPrice: string | null;
  quantity: string;
  leverage?: number;
  takeProfit?: string | null;
  stopLoss?: string | null;
  fees?: string | null;
  entryFee?: string | null;
  exitFee?: string | null;
  totalFees?: string | null;
  grossPnl?: string | null;
  closeReason: 'TP' | 'SL' | 'FORCE' | 'EXPIRED' | null;
  realizedPnl: string | null;
  openedAt: string;
  closedAt: string | null;
}

export interface TraderSummary {
  id: string;
  symbol: string;
  status: string;
  realizedPnl: string;
  unrealizedPnl: string;
  totalPnl: string;
  grossRealizedPnl?: string;
  totalFees?: string;
  markPrice: string;
  leverage: number;
  capital: CapitalProgressView;
  currentPosition: CurrentPositionView | null;
  currentPositions?: CurrentPositionView[];
  stats: TraderLifecycleStats;
  timeline: PositionTimelineEntry[];
  distanceToTpPct?: string | null;
  distanceToTpAbs?: string | null;
  distanceToSlPct?: string | null;
  distanceToSlAbs?: string | null;
  openOrders?: number;
  pendingOrders?: number;
  closedOrders?: number;
  orders?: TraderOrderView[];
  behavior?: string;
  grid?: GridTraderView;
}

export interface TrendSignals {
  emaAlignment: boolean;
  priceVsEma: boolean;
  adxStrong: boolean;
  momentumOk: boolean;
  volumeConfirmed: boolean;
}

export interface TrendCandidate {
  symbol: string;
  direction: 'NONE' | 'BULLISH' | 'BEARISH' | string;
  confirmed: boolean;
  strength?: 'STRONG' | 'MODERATE' | 'WEAK' | 'NONE' | string;
  status?: string;
  score: number;
  maxScore?: number;
  requiredScore: number;
  confidence?: number;
  signals?: TrendSignals | Record<string, boolean>;
  multiSignals?: Record<string, boolean>;
  timeframe?: string;
  confirmationTimeframe?: string;
  confirmationConfirmed?: boolean;
  adx?: number;
  priceChangePercent?: string;
  gainRank?: number;
  evaluatedAt?: number;
  timestamp?: number;
  decision?: 'TRADE' | 'NO_TRADE' | string;
  regime?: string;
  confidenceScore?: number;
  rejectionReasons?: string[];
  efficiencyRatio?: number;
  relativeVolume?: number;
  reversalRisk?: number;
  distanceToResistanceATR?: number;
  distanceToSupportATR?: number;
  mtfAligned?: number;
  mtfTotal?: number;
  reasons?: string[];
}

export interface GridTrendView {
  direction: 'NONE' | 'BULLISH' | 'BEARISH' | string;
  confirmed: boolean;
  strength?: string;
  status?: string;
  score: number;
  maxScore?: number;
  requiredScore: number;
  confidence?: number;
  signals: TrendSignals | Record<string, boolean>;
  multiSignals?: Record<string, boolean>;
  timeframe?: string;
  confirmationTimeframe?: string;
  decision?: string;
  regime?: string;
  confidenceScore?: number;
  efficiencyRatio?: number;
  relativeVolume?: number;
  reversalRisk?: number;
  distanceToResistanceATR?: number;
  mtfAligned?: number;
  mtfTotal?: number;
  reasons?: string[];
}

export interface GridLevelView {
  level: number;
  direction: 'LONG' | 'SHORT';
  triggerPrice: string;
  limitPrice: string;
  allocatedMargin: string;
  notional: string;
  leverage?: number;
  quantity: string;
  /** PENDING | ACTIVE | TP_HIT | SL_HIT | CANCELLED | EMPTY */
  status: string;
  entryPrice: string | null;
  exitPrice?: string | null;
  unrealizedPnl: string | null;
  realizedPnl?: string | null;
  tpPrice?: string | null;
  slPrice?: string | null;
  weight?: number;
  allocationPct?: string | null;
  completionReason?: string | null;
  crossed?: boolean;
  eligible?: boolean;
  reasonNotActivated?: string | null;
  /** Near-price: side of last closed position (level itself is reusable). */
  lastSide?: 'LONG' | 'SHORT' | null;
  lastCompletionReason?: string | null;
  lastExitPrice?: string | null;
  lastRealizedPnl?: string | null;
  positionsCompleted?: number;
  nearPriceStatus?: string;
  assignedSide?: 'LONG' | 'SHORT' | null;
}

export interface GridTraderView {
  startPrice: string;
  levelsPerSide: number;
  distancePercent: string;
  takeProfitPercent: string;
  longFilled: number;
  shortFilled: number;
  levels: GridLevelView[];
  profitPercent: string;
  exitReason: string | null;
  currentCapital?: string;
  initialCapital?: string;
  gridDistanceAbs?: string;
  equity?: string;
  maxPerSide?: number;
  maxOpenPositions?: number;
  activeOpenCount?: number;
  longOpen?: number;
  shortOpen?: number;
  capitalHistory?: Array<{ at: string; capital: string; event: string; netPnl?: string }>;
  longSideCapital?: string;
  shortSideCapital?: string;
  longSideUsed?: string;
  shortSideUsed?: string;
  longActive?: number;
  shortActive?: number;
  lastLongLevel?: string | null;
  lastShortLevel?: string | null;
  /** Informational last-level ± spacing (not a destroy trigger). */
  upperDestroyPrice?: string | null;
  lowerDestroyPrice?: string | null;
  capitalScalingEnabled?: boolean;
  /** Equal margin = initialCapital / totalLevels. */
  capitalPerLevel?: string | null;
  /** Sum of open position margins. */
  activePositionMargin?: string | null;
  /** Sum of open position notionals. */
  activePositionNotional?: string | null;
  remainingAvailableCapital?: string | null;
  perPositionNotional?: string | null;
  maxActivePositions?: number;
  totalLevels?: number;
  levelsPending?: number;
  levelsActive?: number;
  levelsTp?: number;
  levelsSl?: number;
  levelsDead?: number;
  levelsTradable?: number;
  lifetimeRemaining?: number;
  destroyConditions?: {
    lifetimeExpired: boolean;
    pastFinalLong?: boolean;
    pastFinalShort?: boolean;
    /** @deprecated removed — no longer a destroy condition */
    allPositionsTp?: boolean;
    remainingMs: number;
  };
  trend?: GridTrendView;
  traderTpTarget?: string;
  traderTpCurrentPnl?: string;
  traderTpProgress?: string;
  traderTpReached?: boolean;
}

export interface TraderDetail extends Trader {
  orders: Order[];
  positions: Position[];
  trades: Trade[];
  statistics: TraderStats | null;
}

export interface Order {
  id: string;
  traderId: string;
  clientOrderId: string;
  exchangeOrderId: string | null;
  symbol: string;
  side: string;
  type: string;
  status: string;
  role: string;
  hedgeLevel: number;
  quantity: string;
  price: string | null;
  stopPrice: string | null;
  filledQuantity: string;
  avgFillPrice: string | null;
  fee: string;
  createdAt: string;
  filledAt: string | null;
}

export interface Position {
  id: string;
  symbol: string;
  side: string;
  role: string;
  entryPrice: string;
  quantity: string;
  unrealizedPnl: string;
  isOpen: boolean;
}

export interface Trade {
  id: string;
  symbol: string;
  side: string;
  quantity: string;
  price: string;
  fee: string;
  realizedPnl: string;
  tradeTime: string;
}

export interface GlobalStats {
  totalTraders: number;
  activeTraders: number;
  completedTraders: number;
  balance?: string;
  equity?: string;
  totalRealizedPnl: string;
  totalUnrealizedPnl?: string;
  totalPnl?: string;
  totalFees: string;
  dailyPnl: string;
  openPositionValue?: string;
  usedMargin?: string;
  availableMargin?: string;
  winRate: string;
  totalEquity?: string;
  equityPerTrader: string;
  positionEquity: string;
  positionNotional: string;
  maxTraders: number;
  leverage: number;
  tradingMode: string;
}

export interface StatsSummary {
  balance?: string;
  equity?: string;
  dailyPnl?: string;
  activeTraders: number;
  maxTraders?: number;
  openPositions?: number;
  openPositionValue?: string;
  usedMargin?: string;
  availableMargin?: string;
  topGainers: Ticker[];
  /** Scanned symbols with trend filter scores (creation gate). */
  trendCandidates?: TrendCandidate[];
  totalEquity?: string;
  totalPnl?: string;
  totalRealizedPnl: string;
  grossRealizedPnl?: string;
  netRealizedPnl?: string;
  totalFees?: string;
  totalUnrealizedPnl: string;
  currentBalance?: string;
  highestBalance24h?: string;
  lowestBalance24h?: string;
  tradingMode?: string;
  botStatus?: string;
  traderBehavior?: string;
  equityPerTrader?: string;
  positionNotional?: string;
  leverage?: number;
  traders?: TraderSummary[];
}

export interface Ticker {
  symbol: string;
  priceChangePercent: string;
  lastPrice: string;
}

export interface TraderStats {
  traderId: string;
  symbol: string;
  mode: string;
  totalHedgeLevels: number;
  hedgeWins: number;
  hedgeLosses: number;
  realizedPnl: string;
  winRate: string;
}

export interface SystemHealth {
  status: string;
  uptime: number;
  database: boolean;
  redis: boolean;
  binanceApi: boolean;
  binanceWs: boolean;
  activeTraders: number;
  cpuPercent: number;
  memoryMb: number;
  timestamp: string;
}

export interface AppLog {
  id: string;
  level: string;
  message: string;
  context: string | null;
  meta: string | null;
  timestamp: string;
}

export interface Configuration {
  id: string;
  maxTraders: number;
  traderLifetimeHours: number;
  initialCapital: string;
  positionSize: string;
  leverage: number;
  marginMode: string;
  takeProfitPercent: string;
  stopLossPercent: string;
  startingSide: 'LONG' | 'SHORT';
  capitalSteps: number;
  switchPositionOnTakeProfit?: boolean;
  traderBehavior?: 'grid_directional';
  gridLevelsPerSide?: number;
  gridDistancePercent?: string;
  traderTakeProfitPercent?: string;
  traderMaxLifetimeHours?: number;
  refreshInterval: number;
  retryLimit: number;
  feeRate: string;
  makerFeeRate?: string;
  takerFeeRate?: string;
  slippage: string;
  mode: string;
  isPaused: boolean;
}
