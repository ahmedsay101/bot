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

export interface ChartPositionLevel {
  id: string;
  symbol: string;
  color: string;
  status: string;
  entry: number;
  takeProfit: number;
  stopLoss: number;
}

function zoneFill(z: ChartZone): string {
  if (z.permanentlyExcluded) return 'rgba(239,68,68,0.22)';
  if (z.status === 'VALID') return 'rgba(45,212,191,0.22)';
  return 'rgba(100,116,139,0.18)';
}

function finite(n: number): boolean {
  return Number.isFinite(n);
}

export function DailyCandleChart({
  candles,
  zones,
  mark,
  positions = [],
}: {
  candles: DailyBar[];
  zones: ChartZone[];
  mark?: number;
  positions?: ChartPositionLevel[];
}): React.ReactElement {
  const layout = useMemo(() => {
    const w = 960;
    const h = 340;
    const padL = 68;
    const padR = 108;
    const padT = 28;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const prices: number[] = [];
    for (const c of candles) {
      prices.push(Number(c.high), Number(c.low));
    }
    for (const z of zones) {
      prices.push(Number(z.zoneLower), Number(z.zoneUpper));
    }
    if (mark != null && finite(mark)) prices.push(mark);
    for (const p of positions) {
      prices.push(p.entry, p.takeProfit, p.stopLoss);
    }
    const valid = prices.filter(finite);
    if (valid.length === 0) {
      return {
        w, h, padL, padT, plotW, plotH,
        bars: [] as never[],
        yTicks: [] as number[],
        yScale: (_p: number) => 0,
        empty: true,
      };
    }
    let yMin = Math.min(...valid);
    let yMax = Math.max(...valid);
    const pad = (yMax - yMin) * 0.06 || yMax * 0.01 || 1;
    yMin -= pad;
    yMax += pad;
    const xScale = (i: number): number => padL + ((i + 0.5) / Math.max(1, candles.length)) * plotW;
    const yScale = (p: number): number => padT + ((yMax - p) / (yMax - yMin)) * plotH;
    const slot = plotW / Math.max(1, candles.length);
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
    return { w, h, padL, padT, plotW, plotH, bars, yTicks, yScale, empty: false };
  }, [candles, zones, mark, positions]);

  if (layout.empty) {
    return (
      <Box sx={{ height: 280, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Typography color="text.secondary">No daily candles yet.</Typography>
      </Box>
    );
  }

  const { w, h, padL, padT, plotW, plotH, bars, yTicks, yScale } = layout;
  const first = candles[0];
  const last = candles[candles.length - 1];

  const levelLines = positions.flatMap((p) => ([
    { key: `${p.id}-e`, price: p.entry, color: p.color, dash: undefined as string | undefined, width: 2, label: `E ${p.entry.toLocaleString(undefined, { maximumFractionDigits: 4 })}` },
    { key: `${p.id}-tp`, price: p.takeProfit, color: p.color, dash: '7 4', width: 1.4, label: `TP ${p.takeProfit.toLocaleString(undefined, { maximumFractionDigits: 4 })}` },
    { key: `${p.id}-sl`, price: p.stopLoss, color: p.color, dash: '2 3', width: 1.4, label: `SL ${p.stopLoss.toLocaleString(undefined, { maximumFractionDigits: 4 })}` },
  ])).filter((l) => finite(l.price)).sort((a, b) => b.price - a.price);

  const labelYs: number[] = [];
  for (const line of levelLines) {
    let y = yScale(line.price);
    const prev = labelYs[labelYs.length - 1];
    if (prev != null && y - prev < 13) y = prev + 13;
    labelYs.push(y);
  }

  return (
    <Box sx={{ width: '100%', height: 340 }}>
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="100%" role="img" aria-label="Daily candlestick chart with position levels">
        <text x={padL} y={16} fill="#94a3b8" fontSize="11">
          {positions.length > 0
            ? 'Pair color: solid entry · dashed TP · dotted SL'
            : 'Resistance zones in teal; mark is blue dashed'}
        </text>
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
        {mark != null && finite(mark) && (
          <line
            x1={padL}
            x2={padL + plotW}
            y1={yScale(mark)}
            y2={yScale(mark)}
            stroke="#60a5fa"
            strokeDasharray="4 4"
          />
        )}
        {levelLines.map((line, i) => (
          <g key={line.key}>
            <line
              x1={padL}
              x2={padL + plotW}
              y1={yScale(line.price)}
              y2={yScale(line.price)}
              stroke={line.color}
              strokeWidth={line.width}
              strokeDasharray={line.dash}
            />
            <text
              x={padL + plotW + 6}
              y={labelYs[i] + 3}
              fill={line.color}
              fontSize="10"
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {line.label}
            </text>
          </g>
        ))}
        {yTicks.map((t) => (
          <text key={t} x={padL - 8} y={yScale(t) + 3} textAnchor="end" fill="#94a3b8" fontSize="11">
            {t.toLocaleString(undefined, { maximumFractionDigits: 4 })}
          </text>
        ))}
        {first != null && last != null && (
          <>
            <text x={padL} y={padT + plotH + 20} fill="#94a3b8" fontSize="11">
              {new Date(first.openTime).toISOString().slice(0, 10)}
            </text>
            <text x={padL + plotW} y={padT + plotH + 20} textAnchor="end" fill="#94a3b8" fontSize="11">
              {new Date(last.openTime).toISOString().slice(0, 10)}
            </text>
          </>
        )}
      </svg>
    </Box>
  );
}
