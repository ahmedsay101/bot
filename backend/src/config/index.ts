import Joi from 'joi';
import dotenv from 'dotenv';

dotenv.config();

interface AppConfig {
  node: {
    env: string;
    port: number;
    workerPort: number;
  };
  database: {
    url: string;
  };
  redis: {
    url: string;
    host: string;
    port: number;
    password?: string;
  };
  binance: {
    apiKey: string;
    secretKey: string;
    baseUrl: string;
    futuresBaseUrl: string;
    futuresWsUrl: string;
    testnet: boolean;
  };
  jwt: {
    secret: string;
    expiresIn: string;
  };
  trading: {
    mode: 'LIVE' | 'SIMULATION';
    maxTraders: number;
    initialCapital: string;
    positionSize: string;
    leverage: number;
    marginMode: 'ISOLATED' | 'CROSSED';
    traderLifetimeHours: number;
    takeProfitPercent: string;
    stopLossPercent: string;
    startingSide: 'LONG' | 'SHORT';
    capitalSteps: number;
    /** TP→opposite / SL→same when true; default false = legacy. */
    switchPositionOnTakeProfit: boolean;
    /** grid_directional | near_price_directional */
    traderBehavior: 'grid_directional' | 'near_price_directional';
    gridLevelsPerSide: number;
    /** Percent points, e.g. '5' = 5%. */
    gridDistancePercent: string;
    /** true = triangular scaling; false = equal margin across all levels. */
    gridCapitalScalingEnabled: boolean;
    gridBoundaryPercent?: string;
    gridSpacingPercent?: string;
    gridActivationMultiplier?: string;
    stopLimitOffsetPercent?: string;
    /** Percent points, e.g. '10' = 10%. */
    traderTakeProfitPercent: string;
    traderMaxLifetimeHours: number;
    trendDetectionEnabled: boolean;
    trendPrimaryTimeframe: string;
    trendConfirmationTimeframe: string;
    trendEmaFast: number;
    trendEmaSlow: number;
    trendAdxPeriod: number;
    trendMinAdx: number;
    trendStrongAdx: number;
    trendVolumeMultiplier: number;
    trendMinConfirmationScore: number;
    trendStrongMinScore: number;
    trendRocPeriod: number;
    trendMomentumThreshold: number;
    trendAnalysisConcurrency: number;
    trendResultCacheSeconds: number;
    trendResultMaxAgeSeconds: number;
    trendMinStrongConfidence: number;
    trendMinEfficiency: number;
    trendMinRoomAtr: number;
    trendMaxReversalRisk: number;
    trendMinMtfAgree: number;
    trendMinCategoryConfirmed: number;
    trendMinCoreConfirmed: number;
    trendDevelopingStrongEnabled: boolean;
    trendStrongRegimeEnabled: boolean;
    topGainersLimit: number;
    min24hChangePercent: string;
    refreshInterval: number;
    retryLimit: number;
    feeRate: string;
    makerFeeRate: string;
    takerFeeRate: string;
    slippage: string;
    /** When true, wipe traders/orders/ledger on every boot (fresh start). */
    resetDbOnStart: boolean;
  };
  /** Isolated Daily Resistance SHORT strategy. DRS_* env keys only. */
  drs: {
    strategyName: string;
    topGainersCount: number;
    maxActivePositions: number;
    takeProfitPercent: string;
    stopLossPercent: string;
    positionSizingBase: 'EQUITY' | 'BALANCE';
    leverage: number;
    resistanceTimeframe: string;
    resistanceLookbackDays: number;
    resistanceMaxLevelsPerSymbol: number;
    resistanceMinTouches: number;
    resistanceAtrTolerance: string;
    resistanceMinScore: number;
    swingLeft: number;
    swingRight: number;
    entryTimeInForce: string;
    tradingEnabled: boolean;
    scanIntervalMs: number;
  };
  logging: {
    level: string;
    dir: string;
  };
}

const schema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().integer().min(1).max(65535).default(5000),
  WORKER_PORT: Joi.number().integer().min(1).max(65535).default(3002),
  DATABASE_URL: Joi.string().required(),
  REDIS_URL: Joi.string().default('redis://localhost:6379'),
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().integer().default(6379),
  REDIS_PASSWORD: Joi.string().optional().allow(''),
  BINANCE_API_KEY: Joi.string().required(),
  BINANCE_SECRET_KEY: Joi.string().required(),
  BINANCE_BASE_URL: Joi.string().default('https://api.binance.com/api/v3'),
  BINANCE_FUTURES_BASE_URL: Joi.string().default('https://fapi.binance.com/fapi/v1'),
  BINANCE_FUTURES_WS_URL: Joi.string().default('wss://fstream.binance.com'),
  BINANCE_TESTNET: Joi.boolean().default(false),
  JWT_SECRET: Joi.string().min(32).required(),
  TRADING_MODE: Joi.string().valid('LIVE', 'SIMULATION').default('SIMULATION'),
  MAX_TRADERS: Joi.number().integer().min(1).max(50).default(1),
  INITIAL_CAPITAL: Joi.string().default('2000'),
  POSITION_SIZE: Joi.string().default('100'),
  LEVERAGE: Joi.number().integer().min(1).max(125).default(10),
  MARGIN_MODE: Joi.string().valid('ISOLATED', 'CROSSED').default('ISOLATED'),
  TRADER_LIFETIME_HOURS: Joi.number().min(0.001).max(720).default(24),
  TAKE_PROFIT_PERCENT: Joi.string().default('0.10'),
  STOP_LOSS_PERCENT: Joi.string().default('0.10'),
  STARTING_SIDE: Joi.string().valid('SHORT', 'LONG').default('SHORT'),
  CAPITAL_STEPS: Joi.number().integer().min(1).max(100).default(5),
  SWITCH_POSITION_ON_TAKE_PROFIT: Joi.boolean().default(false),
  GRID_LEVELS_PER_SIDE: Joi.number().integer().min(1).max(100).default(10),
  GRID_DISTANCE_PERCENT: Joi.string().default('2'),
  /** true = triangular side-pool scaling; false = equal margin across all levels (both sides). */
  GRID_CAPITAL_SCALING_ENABLED: Joi.boolean().default(true),
  TRADER_BEHAVIOR: Joi.string().valid('grid_directional', 'near_price_directional').default('grid_directional'),
  GRID_BOUNDARY_PERCENT: Joi.string().default('40'),
  GRID_SPACING_PERCENT: Joi.string().optional().allow(''),
  GRID_ACTIVATION_MULTIPLIER: Joi.string().default('2'),
  STOP_LIMIT_OFFSET_PERCENT: Joi.string().default('0.05'),
  TRADER_TAKE_PROFIT_PERCENT: Joi.string().default('10'),
  TRADER_MAX_LIFETIME_HOURS: Joi.number().min(0.001).max(720).default(12),
  TREND_DETECTION_ENABLED: Joi.boolean().default(false),
  TREND_PRIMARY_TIMEFRAME: Joi.string().default('15m'),
  TREND_CONFIRMATION_TIMEFRAME: Joi.string().default('1h'),
  TREND_EMA_FAST: Joi.number().integer().min(2).max(500).default(20),
  TREND_EMA_SLOW: Joi.number().integer().min(3).max(500).default(50),
  TREND_ADX_PERIOD: Joi.number().integer().min(2).max(100).default(14),
  TREND_MIN_ADX: Joi.number().min(0).max(100).default(22),
  TREND_STRONG_ADX: Joi.number().min(0).max(100).default(28),
  TREND_VOLUME_MULTIPLIER: Joi.number().min(0).default(1.1),
  TREND_MIN_CONFIRMATION_SCORE: Joi.number().integer().min(1).max(6).default(4),
  TREND_STRONG_MIN_SCORE: Joi.number().integer().min(1).max(7).default(6),
  TREND_ROC_PERIOD: Joi.number().integer().min(1).max(100).default(10),
  TREND_MOMENTUM_THRESHOLD: Joi.number().default(0.5),
  TREND_ANALYSIS_CONCURRENCY: Joi.number().integer().min(1).max(20).default(5),
  TREND_RESULT_CACHE_SECONDS: Joi.number().integer().min(0).max(600).default(60),
  TREND_RESULT_MAX_AGE_SECONDS: Joi.number().integer().min(30).max(3600).default(300),
  TREND_MIN_STRONG_CONFIDENCE: Joi.number().integer().min(50).max(100).default(72),
  TREND_MIN_EFFICIENCY: Joi.number().min(0.05).max(1).default(0.45),
  TREND_MIN_ROOM_ATR: Joi.number().min(0).max(20).default(1.0),
  TREND_MAX_REVERSAL_RISK: Joi.number().min(0).max(100).default(75),
  TREND_MIN_MTF_AGREE: Joi.number().integer().min(1).max(4).default(2),
  TREND_MIN_CATEGORY_CONFIRMED: Joi.number().integer().min(2).max(11).default(4),
  TREND_MIN_CORE_CONFIRMED: Joi.number().integer().min(2).max(4).default(4),
  TREND_DEVELOPING_STRONG_ENABLED: Joi.boolean().default(true),
  TREND_STRONG_REGIME_ENABLED: Joi.boolean().default(true),
  TOP_GAINERS_LIMIT: Joi.number().integer().min(1).max(200).default(50),
  MIN_24H_CHANGE_PERCENT: Joi.string().default('50'),
  REFRESH_INTERVAL: Joi.number().integer().min(5000).default(60000),
  RETRY_LIMIT: Joi.number().integer().min(1).max(20).default(5),
  FEE_RATE: Joi.string().default('0.0005'),
  /** Binance USDⓈ-M Futures regular maker (0.02%). */
  MAKER_FEE_RATE: Joi.string().default('0.0002'),
  /** Binance USDⓈ-M Futures regular taker (0.05%). */
  TAKER_FEE_RATE: Joi.string().default('0.0005'),
  SLIPPAGE: Joi.string().default('0.0001'),
  // Wipe trading history on every boot (default on for clean debug runs)
  RESET_DB_ON_START: Joi.boolean().default(true),
  DRS_STRATEGY_NAME: Joi.string().default('DAILY_RESISTANCE_SHORT'),
  DRS_TOP_GAINERS_COUNT: Joi.number().integer().min(1).max(50).default(3),
  DRS_MAX_ACTIVE_POSITIONS: Joi.number().integer().min(1).max(50).default(3),
  DRS_TAKE_PROFIT_PERCENT: Joi.string().default('15'),
  DRS_STOP_LOSS_PERCENT: Joi.string().default('15'),
  DRS_POSITION_SIZING_BASE: Joi.string().valid('EQUITY', 'BALANCE').default('EQUITY'),
  DRS_LEVERAGE: Joi.number().integer().min(1).max(125).default(1),
  DRS_RESISTANCE_TIMEFRAME: Joi.string().default('1d'),
  DRS_RESISTANCE_LOOKBACK_DAYS: Joi.number().integer().min(30).max(1500).default(365),
  DRS_RESISTANCE_MAX_LEVELS_PER_SYMBOL: Joi.number().integer().min(1).max(50).default(10),
  DRS_RESISTANCE_MIN_TOUCHES: Joi.number().integer().min(1).max(20).default(2),
  DRS_RESISTANCE_ATR_TOLERANCE: Joi.string().default('0.25'),
  DRS_RESISTANCE_MIN_SCORE: Joi.number().integer().min(0).max(100).default(75),
  DRS_SWING_LEFT: Joi.number().integer().min(1).max(20).default(3),
  DRS_SWING_RIGHT: Joi.number().integer().min(1).max(20).default(3),
  DRS_ENTRY_TIME_IN_FORCE: Joi.string().default('GTC'),
  DRS_TRADING_ENABLED: Joi.boolean().default(false),
  DRS_SCAN_INTERVAL_MS: Joi.number().integer().min(5000).default(60000),
  LOG_LEVEL: Joi.string().valid('error', 'warn', 'info', 'debug').default('info'),
  LOG_DIR: Joi.string().default('logs'),
});

function loadConfig(): AppConfig {
  const { error, value: env } = schema.validate(process.env, { allowUnknown: true, abortEarly: false });

  if (error != null) {
    const messages = error.details.map((d) => d.message).join('\n');
    throw new Error(`Configuration validation error:\n${messages}`);
  }

  return {
    node: {
      env: env.NODE_ENV as string,
      port: env.PORT as number,
      workerPort: env.WORKER_PORT as number,
    },
    database: {
      url: env.DATABASE_URL as string,
    },
    redis: {
      url: env.REDIS_URL as string,
      host: env.REDIS_HOST as string,
      port: env.REDIS_PORT as number,
      password: (env.REDIS_PASSWORD as string) || undefined,
    },
    binance: {
      apiKey: env.BINANCE_API_KEY as string,
      secretKey: env.BINANCE_SECRET_KEY as string,
      baseUrl: env.BINANCE_BASE_URL as string,
      futuresBaseUrl: env.BINANCE_FUTURES_BASE_URL as string,
      futuresWsUrl: env.BINANCE_FUTURES_WS_URL as string,
      testnet: env.BINANCE_TESTNET as boolean,
    },
    jwt: {
      secret: env.JWT_SECRET as string,
      expiresIn: '24h',
    },
    trading: {
      mode: env.TRADING_MODE as 'LIVE' | 'SIMULATION',
      maxTraders: env.MAX_TRADERS as number,
      initialCapital: env.INITIAL_CAPITAL as string,
      positionSize: env.POSITION_SIZE as string,
      leverage: env.LEVERAGE as number,
      marginMode: env.MARGIN_MODE as 'ISOLATED' | 'CROSSED',
      traderLifetimeHours: env.TRADER_LIFETIME_HOURS as number,
      takeProfitPercent: env.TAKE_PROFIT_PERCENT as string,
      stopLossPercent: env.STOP_LOSS_PERCENT as string,
      startingSide: env.STARTING_SIDE as 'LONG' | 'SHORT',
      capitalSteps: env.CAPITAL_STEPS as number,
      switchPositionOnTakeProfit: env.SWITCH_POSITION_ON_TAKE_PROFIT as boolean,
      traderBehavior: env.TRADER_BEHAVIOR as 'grid_directional' | 'near_price_directional',
      gridLevelsPerSide: env.GRID_LEVELS_PER_SIDE as number,
      gridDistancePercent: env.GRID_DISTANCE_PERCENT as string,
      gridCapitalScalingEnabled: env.GRID_CAPITAL_SCALING_ENABLED as boolean,
      gridBoundaryPercent: env.GRID_BOUNDARY_PERCENT as string,
      gridSpacingPercent: (env.GRID_SPACING_PERCENT as string) || (env.GRID_DISTANCE_PERCENT as string),
      gridActivationMultiplier: env.GRID_ACTIVATION_MULTIPLIER as string,
      stopLimitOffsetPercent: env.STOP_LIMIT_OFFSET_PERCENT as string,
      traderTakeProfitPercent: env.TRADER_TAKE_PROFIT_PERCENT as string,
      traderMaxLifetimeHours: env.TRADER_MAX_LIFETIME_HOURS as number,
      trendDetectionEnabled: env.TREND_DETECTION_ENABLED as boolean,
      trendPrimaryTimeframe: env.TREND_PRIMARY_TIMEFRAME as string,
      trendConfirmationTimeframe: env.TREND_CONFIRMATION_TIMEFRAME as string,
      trendEmaFast: env.TREND_EMA_FAST as number,
      trendEmaSlow: env.TREND_EMA_SLOW as number,
      trendAdxPeriod: env.TREND_ADX_PERIOD as number,
      trendMinAdx: env.TREND_MIN_ADX as number,
      trendStrongAdx: env.TREND_STRONG_ADX as number,
      trendVolumeMultiplier: env.TREND_VOLUME_MULTIPLIER as number,
      trendMinConfirmationScore: env.TREND_MIN_CONFIRMATION_SCORE as number,
      trendStrongMinScore: env.TREND_STRONG_MIN_SCORE as number,
      trendRocPeriod: env.TREND_ROC_PERIOD as number,
      trendMomentumThreshold: env.TREND_MOMENTUM_THRESHOLD as number,
      trendAnalysisConcurrency: env.TREND_ANALYSIS_CONCURRENCY as number,
      trendResultCacheSeconds: env.TREND_RESULT_CACHE_SECONDS as number,
      trendResultMaxAgeSeconds: env.TREND_RESULT_MAX_AGE_SECONDS as number,
      trendMinStrongConfidence: env.TREND_MIN_STRONG_CONFIDENCE as number,
      trendMinEfficiency: env.TREND_MIN_EFFICIENCY as number,
      trendMinRoomAtr: env.TREND_MIN_ROOM_ATR as number,
      trendMaxReversalRisk: env.TREND_MAX_REVERSAL_RISK as number,
      trendMinMtfAgree: env.TREND_MIN_MTF_AGREE as number,
      trendMinCategoryConfirmed: env.TREND_MIN_CATEGORY_CONFIRMED as number,
      trendMinCoreConfirmed: env.TREND_MIN_CORE_CONFIRMED as number,
      trendDevelopingStrongEnabled: env.TREND_DEVELOPING_STRONG_ENABLED as boolean,
      trendStrongRegimeEnabled: env.TREND_STRONG_REGIME_ENABLED as boolean,
      topGainersLimit: env.TOP_GAINERS_LIMIT as number,
      min24hChangePercent: env.MIN_24H_CHANGE_PERCENT as string,
      refreshInterval: env.REFRESH_INTERVAL as number,
      retryLimit: env.RETRY_LIMIT as number,
      feeRate: (env.TAKER_FEE_RATE as string) || (env.FEE_RATE as string),
      makerFeeRate: env.MAKER_FEE_RATE as string,
      takerFeeRate: (env.TAKER_FEE_RATE as string) || (env.FEE_RATE as string),
      slippage: env.SLIPPAGE as string,
      resetDbOnStart: env.RESET_DB_ON_START as boolean,
    },
    drs: {
      strategyName: env.DRS_STRATEGY_NAME as string,
      topGainersCount: env.DRS_TOP_GAINERS_COUNT as number,
      maxActivePositions: env.DRS_MAX_ACTIVE_POSITIONS as number,
      takeProfitPercent: env.DRS_TAKE_PROFIT_PERCENT as string,
      stopLossPercent: env.DRS_STOP_LOSS_PERCENT as string,
      positionSizingBase: env.DRS_POSITION_SIZING_BASE as 'EQUITY' | 'BALANCE',
      leverage: env.DRS_LEVERAGE as number,
      resistanceTimeframe: env.DRS_RESISTANCE_TIMEFRAME as string,
      resistanceLookbackDays: env.DRS_RESISTANCE_LOOKBACK_DAYS as number,
      resistanceMaxLevelsPerSymbol: env.DRS_RESISTANCE_MAX_LEVELS_PER_SYMBOL as number,
      resistanceMinTouches: env.DRS_RESISTANCE_MIN_TOUCHES as number,
      resistanceAtrTolerance: env.DRS_RESISTANCE_ATR_TOLERANCE as string,
      resistanceMinScore: env.DRS_RESISTANCE_MIN_SCORE as number,
      swingLeft: env.DRS_SWING_LEFT as number,
      swingRight: env.DRS_SWING_RIGHT as number,
      entryTimeInForce: env.DRS_ENTRY_TIME_IN_FORCE as string,
      tradingEnabled: env.DRS_TRADING_ENABLED as boolean,
      scanIntervalMs: env.DRS_SCAN_INTERVAL_MS as number,
    },
    logging: {
      level: env.LOG_LEVEL as string,
      dir: env.LOG_DIR as string,
    },
  };
}

export const config = loadConfig();
export type { AppConfig };
