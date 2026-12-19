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

export const systemApi = {
  getHealth: () => apiClient.get<ApiResponse<SystemHealth>>('/system/health'),
  getLogs: (params?: { level?: string; limit?: number }) =>
    apiClient.get<ApiResponse<AppLog[]>>('/system/logs', { params }),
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

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  error?: string;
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
