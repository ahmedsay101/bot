import { useQuery } from '@tanstack/react-query';
import { drsApi, systemApi } from '../services/api';

export const queryKeys = {
  health: ['system', 'health'] as const,
  logs: (level?: string) => ['system', 'logs', level] as const,
  drsSnapshot: ['drs', 'snapshot'] as const,
  drsKlines: (symbol: string) => ['drs', 'klines', symbol] as const,
};

export function useSystemHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => systemApi.getHealth().then((r) => r.data.data),
    refetchInterval: 10000,
  });
}

export function useLogs(level?: string, limit = 100) {
  return useQuery({
    queryKey: queryKeys.logs(level),
    queryFn: () => systemApi.getLogs({ level, limit }).then((r) => r.data.data),
    refetchInterval: 30000,
  });
}

export function useDrsSnapshot() {
  return useQuery({
    queryKey: queryKeys.drsSnapshot,
    queryFn: () => drsApi.snapshot().then((r) => r.data.data),
    refetchInterval: 4000,
    staleTime: 0,
  });
}

export function useDrsKlines(symbol: string | null) {
  return useQuery({
    queryKey: queryKeys.drsKlines(symbol ?? ''),
    queryFn: () => drsApi.klines(symbol!).then((r) => r.data.data),
    enabled: symbol != null && symbol.length > 0,
    refetchInterval: 60_000,
    staleTime: 15_000,
  });
}
