import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../hooks/useQueries';
import { useSystemStore } from '../stores/systemStore';
import type { DrsSnapshot } from './api';

const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const WS_URL = import.meta.env.VITE_WS_URL ?? `${wsProtocol}//${window.location.host}/ws`;

export function useWebSocket(): void {
  const qc = useQueryClient();
  const ws = useRef<WebSocket | null>(null);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalClose = useRef(false);
  const setConnected = useSystemStore((s) => s.setDashboardWsConnected);
  const touchWs = useSystemStore((s) => s.touchWsMessage);

  useEffect(() => {
    intentionalClose.current = false;

    const connect = (): void => {
      ws.current = new WebSocket(WS_URL);

      ws.current.onopen = () => {
        console.log('Dashboard WS connected', WS_URL);
        setConnected(true);
      };

      ws.current.onmessage = (event) => {
        touchWs();
        try {
          const msg = JSON.parse(event.data as string) as { type?: string };
          if (msg.type === 'DRS_SNAPSHOT') {
            qc.setQueryData<DrsSnapshot>(queryKeys.drsSnapshot, msg as DrsSnapshot);
          }
        } catch {
          // ignore malformed
        }
      };

      ws.current.onclose = () => {
        setConnected(false);
        if (!intentionalClose.current) {
          reconnectTimer.current = setTimeout(connect, 2000);
        }
      };

      ws.current.onerror = () => {
        setConnected(false);
        ws.current?.close();
      };
    };

    connect();

    return () => {
      intentionalClose.current = true;
      if (reconnectTimer.current != null) clearTimeout(reconnectTimer.current);
      ws.current?.close();
      setConnected(false);
    };
  }, [qc, setConnected, touchWs]);
}
