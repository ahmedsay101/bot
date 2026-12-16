import React, { useMemo } from 'react';
import { Box, Typography } from '@mui/material';

export interface DailyBar {
  openTime: number;
  open: string;
  high: string;
  low: string;
  close: string;
  isClosed?: boolean;
}

export interface ChartZone {
  id: string;
  zoneLower: string;
  zoneUpper: string;
  status?: string;
  permanentlyExcluded?: boolean;
}

function zoneFill(z: ChartZone): string {
  if (z.permanentlyExcluded) return 'rgba(239,68,68,0.22)';
  if (z.status === 'VALID') return 'rgba(45,212,191,0.22)';
  return 'rgba(100,116,139,0.18)';
}

export function DailyCandleChart({
  candles,
  zones,
  mark,
}: {
  candles: DailyBar[];
  zones: ChartZone[];
  mark?: number;
}): React.ReactElement {
  const layout = useMemo(() => {
    const w = 900;
    const h = 320;
    const padL = 68;
    const padR = 16;
    const padT = 16;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    if (candles.length === 0) {
      return { w, h, padL, padT, plotW, plotH, bars: [] as never[], yMin: 0, yMax: 1, yTicks: [] as number[], xScale: (_i: number) => 0, yScale: (_p: number) => 0 };
    }
    const highs = candles.map((c) => Number(c.high));
    const lows = candles.map((c) => Number(c.low));
    let yMin = Math.min(...lows);
    let yMax = Math.max(...highs);
    for (const z of zones) {
      yMin = Math.min(yMin, Number(z.zoneLower));
      yMax = Math.max(yMax, Number(z.zoneUpper));
    }
    if (mark != null && Number.isFinite(mark)) {
      yMin = Math.min(yMin, mark);
      yMax = Math.max(yMax, mark);
    }
    const pad = (yMax - yMin) * 0.06 || yMax * 0.01 || 1;
    yMin -= pad;
    yMax += pad;
    const xScale = (i: number): number => padL + ((i + 0.5) / candles.length) * plotW;
    const yScale = (p: number): number => padT + ((yMax - p) / (yMax - yMin)) * plotH;
    const slot = plotW / candles.length;
    const bodyW = Math.max(1.5, Math.min(10, slot * 0.62));
    const bars = candles.map((c, i) => {
      const o = Number(c.open);
      const cl = Number(c.close);
      const hi = Number(c.high);
      const lo = Number(c.low);
      const x = xScale(i);
      const up = cl >= o;
      return {
        x,
        wickY1: yScale(hi),
        wickY2: yScale(lo),
        bodyY: yScale(Math.max(o, cl)),
        bodyH: Math.max(1, Math.abs(yScale(o) - yScale(cl))),
        bodyW,
        up,
        open: c.isClosed === false,
      };
    });
    const yTicks: number[] = [];
    for (let i = 0; i <= 4; i++) yTicks.push(yMin + ((yMax - yMin) * i) / 4);
    return { w, h, padL, padT, plotW, plotH, bars, yMin, yMax, yTicks, xScale, yScale };
  }, [candles, zones, mark]);

  if (candles.length === 0) {
    return (
      <Box sx={{ height: 280, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Typography color="text.secondary">No daily candles yet.</Typography>
      </Box>
    );
  }

  const { w, h, padL, padT, plotW, plotH, bars, yTicks, yScale } = layout;
  const first = candles[0];
  const last = candles[candles.length - 1];

  return (
    <Box sx={{ width: '100%', height: 320 }}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" role="img" aria-label="Daily candlestick chart">
        {zones.map((z) => {
          const y1 = yScale(Number(z.zoneUpper));
          const y2 = yScale(Number(z.zoneLower));
          return (
            <rect
              key={z.id}
              x={padL}
              y={Math.min(y1, y2)}
              width={plotW}
              height={Math.max(1, Math.abs(y2 - y1))}
              fill={zoneFill(z)}
            />
          );
        })}
        {bars.map((b, i) => (
          <g key={i} opacity={b.open ? 0.55 : 1}>
            <line x1={b.x} x2={b.x} y1={b.wickY1} y2={b.wickY2} stroke={b.up ? '#2dd4bf' : '#f87171'} strokeWidth={1} />
            <rect
              x={b.x - b.bodyW / 2}
              y={b.bodyY}
              width={b.bodyW}
              height={b.bodyH}
              fill={b.up ? '#2dd4bf' : '#f87171'}
            />
          </g>
        ))}
        {mark != null && Number.isFinite(mark) && (
          <line
            x1={padL}
            x2={padL + plotW}
            y1={yScale(mark)}
            y2={yScale(mark)}
            stroke="#60a5fa"
            strokeDasharray="4 4"
          />
        )}
        {yTicks.map((t) => (
          <text key={t} x={padL - 8} y={yScale(t) + 3} textAnchor="end" fill="#94a3b8" fontSize="11">
            {t.toLocaleString(undefined, { maximumFractionDigits: 4 })}
          </text>
        ))}
        <text x={padL} y={padT + plotH + 20} fill="#94a3b8" fontSize="11">
          {new Date(first.openTime).toISOString().slice(0, 10)}
        </text>
        <text x={padL + plotW} y={padT + plotH + 20} textAnchor="end" fill="#94a3b8" fontSize="11">
          {new Date(last.openTime).toISOString().slice(0, 10)}
        </text>
      </svg>
    </Box>
  );
}
