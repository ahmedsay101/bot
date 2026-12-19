import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  Divider,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
  LinearProgress,
} from '@mui/material';
import { useDrsKlines, useDrsSnapshot } from '../hooks/useQueries';
import { DailyCandleChart } from '../components/DailyCandleChart';
import type { DrsSnapshot } from '../services/api';
import { pairColor } from '../utils/pairColor';

const OCCUPYING = new Set([
  'ORDER_SUBMITTING',
  'PENDING',
  'PARTIALLY_FILLED',
  'FILLED',
  'PROTECTED',
  'UNPROTECTED',
  'CLOSING',
]);

function money(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v ?? '—');
  return n.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function pnlColor(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return 'text.secondary';
  return n > 0 ? 'success.main' : 'error.main';
}

function StatCard({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <Card>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant="caption" color="text.secondary">{label}</Typography>
        <Typography variant="h6" fontWeight={800} color={color} sx={{ lineHeight: 1.2 }}>{value}</Typography>
        {sub != null && <Typography variant="caption" color="text.secondary">{sub}</Typography>}
      </CardContent>
    </Card>
  );
}

function dash(v: unknown): string {
  if (v == null || v === '') return '—';
  return String(v);
}

function ts(v: unknown): string {
  if (v == null || v === '') return '—';
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
}

function statusColor(status: string, unprotected: boolean): 'error' | 'warning' | 'success' | 'info' | 'default' {
  if (unprotected || status === 'UNPROTECTED') return 'error';
  if (status === 'PENDING' || status === 'ORDER_SUBMITTING') return 'warning';
  if (status === 'PARTIALLY_FILLED' || status === 'FILLED' || status === 'PROTECTED') return 'success';
  if (status === 'CLOSING') return 'info';
  return 'default';
}

function Detail({ label, value, color }: { label: string; value: React.ReactNode; color?: string }) {
  return (
    <Grid item xs={6} sm={4} md={3} lg={2}>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
      <Typography
        variant="body2"
        color={color}
        sx={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all' }}
      >
        {value}
      </Typography>
    </Grid>
  );
}

function PositionDetailCard({
  position,
  mark,
  color,
}: {
  position: Record<string, unknown>;
  mark: number | undefined;
  color: string;
}): React.ReactElement {
  const status = String(position.status ?? '');
  const unprotected = Boolean(position.unprotected);
  const orders = (position.orders as Array<Record<string, unknown>> | undefined) ?? [];
  const entry = Number(position.avgEntryPrice ?? position.entryPrice);
  const distPct = mark != null && Number.isFinite(mark) && Number.isFinite(entry) && mark !== 0
    ? ((entry - mark) / mark) * 100
    : null;

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, mb: 1.5, borderLeft: `4px solid ${color}` }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 1.5 }}>
        <Chip size="small" color={statusColor(status, unprotected)} label={status} />
        {unprotected && <Chip size="small" color="error" label="UNPROTECTED" />}
        <Typography variant="body2" color="text.secondary">
          {String(position.filledQuantity ?? '0')} / {String(position.quantity)} filled
          {distPct != null ? ` · ${distPct >= 0 ? '+' : ''}${distPct.toFixed(2)}% to entry vs mark` : ''}
        </Typography>
      </Box>
      {position.errorMessage != null && String(position.errorMessage).length > 0 && (
        <Alert severity="warning" sx={{ mb: 1.5 }}>{String(position.errorMessage)}</Alert>
      )}
      {unprotected && <Alert severity="error" sx={{ mb: 1.5 }}>TP/SL placement failed.</Alert>}
      <Grid container spacing={1.25}>
        <Detail label="Position id" value={dash(position.id)} />
        <Detail label="Resistance id" value={dash(position.resistanceId)} />
        <Detail label="Fingerprint" value={dash(position.fingerprint)} />
        <Detail label="Client order id" value={dash(position.clientOrderId)} />
        <Detail label="Exchange order id" value={dash(position.exchangeOrderId)} />
        <Detail label="Limit entry" value={money(position.entryPrice)} />
        <Detail label="Avg entry" value={position.avgEntryPrice == null ? '—' : money(position.avgEntryPrice)} />
        <Detail label="Mark" value={mark != null && Number.isFinite(mark) ? money(mark) : '—'} />
        <Detail label="Quantity" value={dash(position.quantity)} />
        <Detail label="Filled qty" value={dash(position.filledQuantity)} />
        <Detail label="Leverage" value={`${dash(position.leverage)}x`} />
        <Detail label="Notional" value={money(position.notional)} />
        <Detail label="Margin" value={money(position.margin)} />
        <Detail label="Take profit" value={money(position.takeProfitPrice)} />
        <Detail label="Stop loss" value={money(position.stopLossPrice)} />
        <Detail label="TP status" value={dash(position.tpStatus)} />
        <Detail label="SL status" value={dash(position.slStatus)} />
        <Detail label="TP client id" value={dash(position.tpClientOrderId)} />
        <Detail label="SL client id" value={dash(position.slClientOrderId)} />
        <Detail label="TP exchange id" value={dash(position.tpExchangeOrderId)} />
        <Detail label="SL exchange id" value={dash(position.slExchangeOrderId)} />
        <Detail label="Unrealized PnL" value={money(position.unrealizedPnl)} color={pnlColor(position.unrealizedPnl)} />
        <Detail label="Realized PnL" value={money(position.realizedPnl)} color={pnlColor(position.realizedPnl)} />
        <Detail label="Fees" value={money(position.fees)} />
        <Detail label="Funding" value={money(position.funding)} />
        <Detail label="Outcome" value={dash(position.outcome)} />
        <Detail label="Opened" value={ts(position.openedAt)} />
        <Detail label="Closed" value={ts(position.closedAt)} />
        <Detail label="Created" value={ts(position.createdAt)} />
        <Detail label="Updated" value={ts(position.updatedAt)} />
      </Grid>
      <Typography variant="subtitle2" fontWeight={800} sx={{ mt: 1.5, mb: 0.5 }}>Orders</Typography>
      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small" sx={{ minWidth: 920 }}>
          <TableHead>
            <TableRow>
              <TableCell>Role</TableCell>
              <TableCell>Side</TableCell>
              <TableCell>Pos side</TableCell>
              <TableCell>Type</TableCell>
              <TableCell align="right">Qty filled</TableCell>
              <TableCell align="right">Price</TableCell>
              <TableCell align="right">Stop</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Client id</TableCell>
              <TableCell>Exchange id</TableCell>
              <TableCell>Filled at</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {orders.map((o) => (
              <TableRow key={String(o.id ?? o.clientOrderId)}>
                <TableCell>{dash(o.role)}</TableCell>
                <TableCell>{dash(o.side)}</TableCell>
                <TableCell>{dash(o.positionSide)}</TableCell>
                <TableCell>{dash(o.type)}</TableCell>
                <TableCell align="right">{dash(o.filledQuantity)} / {dash(o.quantity)}</TableCell>
                <TableCell align="right">{o.price == null ? '—' : money(o.price)}</TableCell>
                <TableCell align="right">{o.stopPrice == null ? '—' : money(o.stopPrice)}</TableCell>
                <TableCell>{dash(o.status)}</TableCell>
                <TableCell sx={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 }}>{dash(o.clientOrderId)}</TableCell>
                <TableCell>{dash(o.exchangeOrderId)}</TableCell>
                <TableCell>{ts(o.filledAt)}</TableCell>
              </TableRow>
            ))}
            {orders.length === 0 && (
              <TableRow><TableCell colSpan={11}>No nested orders on this position.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Box>
    </Box>
  );
}

function ActivePositionsBySymbol({
  positions,
  topGainers,
}: {
  positions: Array<Record<string, unknown>>;
  topGainers: DrsSnapshot['topGainers'];
}): React.ReactElement {
  const live = positions.filter((p) => OCCUPYING.has(String(p.status)));
  const rankOrder = topGainers.map((g) => g.symbol);
  const rank = new Map(topGainers.map((g) => [g.symbol, g.rank]));
  const marks = new Map(topGainers.map((g) => [g.symbol, Number(g.lastPrice)]));
  const grouped = [...live.reduce((map, p) => {
    const symbol = String(p.symbol);
    const list = map.get(symbol) ?? [];
    list.push(p);
    map.set(symbol, list);
    return map;
  }, new Map<string, Array<Record<string, unknown>>>()).entries()]
    .sort((a, b) => (rank.get(a[0]) ?? 999) - (rank.get(b[0]) ?? 999) || a[0].localeCompare(b[0]));

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle1" fontWeight={800} gutterBottom>
          Active / pending positions by symbol ({live.length})
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Occupying slots only: pending LIMIT sells and filled/open shorts. Grouped by symbol with full position and order fields.
        </Typography>
        {grouped.length === 0 && (
          <Typography variant="body2" color="text.secondary">No active or pending DRS positions.</Typography>
        )}
        {grouped.map(([symbol, rows], i) => {
          const pending = rows.filter((p) => {
            const s = String(p.status);
            return s === 'PENDING' || s === 'ORDER_SUBMITTING' || s === 'PARTIALLY_FILLED';
          }).length;
          const open = rows.length - pending;
          const mark = marks.get(symbol);
          return (
            <Box key={symbol} sx={{ mb: i === grouped.length - 1 ? 0 : 2 }}>
              {i > 0 && <Divider sx={{ mb: 2 }} />}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 1, mb: 1 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: pairColor(symbol, rankOrder) }} />
                <Typography variant="subtitle1" fontWeight={800} sx={{ color: pairColor(symbol, rankOrder) }}>{symbol}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {rows.length} {rows.length === 1 ? 'position' : 'positions'} · open {open} · pending {pending}
                  {mark != null && Number.isFinite(mark) ? ` · mark ${money(mark)}` : ''}
                </Typography>
              </Box>
              {rows.map((p) => (
                <PositionDetailCard key={String(p.id)} position={p} mark={mark} color={pairColor(symbol, rankOrder)} />
              ))}
            </Box>
          );
        })}
      </CardContent>
    </Card>
  );
}

export function DrsPage(): React.ReactElement {
  const { data, isLoading, error } = useDrsSnapshot();
  const [focus, setFocus] = useState<string | null>(null);

  const resistances = (data?.resistances ?? []) as Array<Record<string, unknown>>;
  const belowThreshold = (data?.belowThreshold ?? []) as Array<Record<string, unknown>>;
  const potentials = (data?.potentials ?? []) as Array<Record<string, unknown>>;
  const positions = (data?.positions ?? []) as Array<Record<string, unknown>>;
  const exclusions = (data?.exclusions ?? []) as Array<Record<string, unknown>>;
  const chartSymbol = focus ?? data?.topGainers?.[0]?.symbol ?? null;
  const klines = useDrsKlines(chartSymbol);

  const rankOrder = useMemo(() => (data?.topGainers ?? []).map((g) => g.symbol), [data?.topGainers]);

  const chartZones = useMemo(() => {
    return resistances
      .filter((r) => r.symbol === chartSymbol)
      .map((l) => ({
        id: String(l.id),
        zoneLower: String(l.zoneLower),
        zoneUpper: String(l.zoneUpper),
        status: String(l.status ?? ''),
        permanentlyExcluded: Boolean(l.permanentlyExcluded),
      }));
  }, [resistances, chartSymbol]);

  const chartPositions = useMemo(() => {
    return positions
      .filter((p) => OCCUPYING.has(String(p.status)) && String(p.symbol) === chartSymbol)
      .map((p) => ({
        id: String(p.id),
        symbol: String(p.symbol),
        color: pairColor(String(p.symbol), rankOrder),
        status: String(p.status),
        entry: Number(p.avgEntryPrice ?? p.entryPrice),
        takeProfit: Number(p.takeProfitPrice),
        stopLoss: Number(p.stopLossPrice),
      }))
      .filter((p) => Number.isFinite(p.entry));
  }, [positions, chartSymbol, rankOrder]);

  const occupyingSymbols = useMemo(() => {
    const seen = new Set<string>();
    const symbols: string[] = [];
    for (const p of positions) {
      if (!OCCUPYING.has(String(p.status))) continue;
      const symbol = String(p.symbol);
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      symbols.push(symbol);
    }
    return symbols.sort((a, b) => {
      const ia = rankOrder.indexOf(a);
      const ib = rankOrder.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  }, [positions, rankOrder]);

  const mark = Number(
    resistances.find((r) => r.symbol === chartSymbol)?.currentPrice
      ?? data?.topGainers?.find((g) => g.symbol === chartSymbol)?.lastPrice
      ?? NaN,
  );

  if (isLoading) return <LinearProgress />;
  if (error != null) return <Alert severity="error">{String(error)}</Alert>;
  if (data == null) return <Alert severity="info">Waiting for Daily Resistance SHORT snapshot…</Alert>;

  const cap = data.capacity;
  const acc = data.account;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box>
        <Typography variant="h5" fontWeight={800}>Daily Resistance SHORT</Typography>
        <Typography variant="body2" color="text.secondary">
          Independent strategy: LIMIT SELL at daily critical resistance. Potential opportunities are not
          capped; only filled/pending positions occupy the {cap.maxActive} active slots.
          Trading is {data.tradingEnabled ? 'enabled' : 'disabled'} ({data.tradingMode}).
        </Typography>
      </Box>

      {data.errorMessage != null && <Alert severity="error">{data.errorMessage}</Alert>}

      <Grid container spacing={1.5}>
        <Grid item xs={6} md={3}><StatCard label="Wallet balance" value={money(acc.walletBalance)} /></Grid>
        <Grid item xs={6} md={3}><StatCard label="Equity" value={money(acc.equity)} /></Grid>
        <Grid item xs={6} md={3}><StatCard label="Available" value={money(acc.availableBalance)} /></Grid>
        <Grid item xs={6} md={3}>
          <StatCard label="Net strategy PnL" value={money(acc.netPnl)} color={pnlColor(acc.netPnl)} sub={`Realized ${money(acc.realizedPnl)} · Unrealized ${money(acc.unrealizedPnl)}`} />
        </Grid>
        <Grid item xs={6} md={3}><StatCard label="Capacity" value={`${cap.occupied} / ${cap.maxActive}`} sub={`Open ${cap.openPositions} · Pending ${cap.pendingReservations}`} /></Grid>
        <Grid item xs={6} md={3}><StatCard label="Potential opportunities" value={String(cap.potentialCount)} /></Grid>
        <Grid item xs={6} md={3}><StatCard label="Status" value={data.status} sub={data.lastScanAt ? `Scan ${new Date(data.lastScanAt).toLocaleTimeString()}` : 'No scan yet'} /></Grid>
        <Grid item xs={6} md={3}>
          <StatCard
            label="Position mode"
            value={data.positionMode ?? (data.hedgeMode === false ? 'ONE_WAY' : 'HEDGE')}
            sub={`Fees ${money(acc.fees)} · Funding ${money(acc.funding)}`}
          />
        </Grid>
      </Grid>

      <ActivePositionsBySymbol positions={positions} topGainers={data.topGainers} />

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={800} gutterBottom>Top gainers analyzed</Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Rank</TableCell>
                <TableCell>Symbol</TableCell>
                <TableCell align="right">Last</TableCell>
                <TableCell align="right">24h %</TableCell>
                <TableCell align="right">Resistances</TableCell>
                <TableCell align="right">Potentials</TableCell>
                <TableCell>Active</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.topGainers.map((g) => (
                <TableRow
                  key={g.symbol}
                  hover
                  selected={g.symbol === chartSymbol}
                  onClick={() => setFocus(g.symbol)}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>{g.rank}</TableCell>
                  <TableCell><strong>{g.symbol}</strong></TableCell>
                  <TableCell align="right">{money(g.lastPrice)}</TableCell>
                  <TableCell align="right" sx={{ color: Number(g.priceChangePercent) >= 0 ? 'success.main' : 'error.main', fontWeight: 700 }}>
                    {Number(g.priceChangePercent).toFixed(2)}%
                  </TableCell>
                  <TableCell align="right">{g.resistanceCount}</TableCell>
                  <TableCell align="right">{g.potentialCount}</TableCell>
                  <TableCell>{g.hasActive ? <Chip size="small" color="warning" label="YES" /> : '—'}</TableCell>
                </TableRow>
              ))}
              {data.topGainers.length === 0 && (
                <TableRow><TableCell colSpan={7}>No top gainers yet. Wait for the next scan.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, mb: 1 }}>
            <Typography variant="subtitle1" fontWeight={800}>
              Daily candlesticks {chartSymbol != null ? `· ${chartSymbol}` : ''}
            </Typography>
            {occupyingSymbols.map((symbol) => (
              <Chip
                key={symbol}
                size="small"
                label={symbol}
                onClick={() => setFocus(symbol)}
                variant={symbol === chartSymbol ? 'filled' : 'outlined'}
                sx={{
                  color: pairColor(symbol, rankOrder),
                  borderColor: pairColor(symbol, rankOrder),
                  bgcolor: symbol === chartSymbol ? `${pairColor(symbol, rankOrder)}22` : 'transparent',
                  fontWeight: 700,
                }}
              />
            ))}
          </Box>
          {klines.isLoading && <LinearProgress sx={{ mb: 1 }} />}
          <DailyCandleChart
            candles={klines.data?.candles ?? []}
            zones={chartZones}
            mark={Number.isFinite(mark) ? mark : undefined}
            positions={chartPositions}
          />
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Symbol</TableCell>
                <TableCell align="right">Zone</TableCell>
                <TableCell align="right">Entry</TableCell>
                <TableCell align="right">Score</TableCell>
                <TableCell align="right">Touches</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Distance</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {resistances.map((r) => (
                <TableRow key={String(r.id)} hover onClick={() => setFocus(String(r.symbol))} sx={{ cursor: 'pointer' }}>
                  <TableCell>{String(r.symbol)}</TableCell>
                  <TableCell align="right">{money(r.zoneLower)}–{money(r.zoneUpper)}</TableCell>
                  <TableCell align="right">{money(r.representativePrice)}</TableCell>
                  <TableCell align="right">{String(r.score)}</TableCell>
                  <TableCell align="right">{String(r.independentTouches)}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      label={r.permanentlyExcluded ? 'EXCLUDED' : String(r.status)}
                      color={r.permanentlyExcluded ? 'error' : r.status === 'VALID' ? 'success' : 'default'}
                    />
                  </TableCell>
                  <TableCell align="right">{Number(r.distancePct).toFixed(2)}%</TableCell>
                </TableRow>
              ))}
              {resistances.length === 0 && (
                <TableRow><TableCell colSpan={7}>No critical levels (quality filter is strict — empty is valid).</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={800} gutterBottom>
            Below score threshold (display only)
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            These zones scored under DRS_RESISTANCE_MIN_SCORE=75. They never generate entries.
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Symbol</TableCell>
                <TableCell align="right">Zone</TableCell>
                <TableCell align="right">Score</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {belowThreshold.map((r) => (
                <TableRow key={String(r.id)}>
                  <TableCell>{String(r.symbol)}</TableCell>
                  <TableCell align="right">{money(r.zoneLower)}–{money(r.zoneUpper)}</TableCell>
                  <TableCell align="right">{String(r.score)}</TableCell>
                  <TableCell><Chip size="small" label={String(r.status)} /></TableCell>
                </TableRow>
              ))}
              {belowThreshold.length === 0 && (
                <TableRow><TableCell colSpan={4}>No sub-threshold zones on the current scan.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={800} gutterBottom>
            All potential SHORT opportunities ({potentials.length}) — not limited to {cap.maxActive} slots
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>Symbol</TableCell>
                <TableCell>Gainer</TableCell>
                <TableCell align="right">Entry</TableCell>
                <TableCell align="right">Score</TableCell>
                <TableCell align="right">Price</TableCell>
                <TableCell align="right">Dist</TableCell>
                <TableCell align="right">Qty</TableCell>
                <TableCell align="right">Notional</TableCell>
                <TableCell align="right">Margin</TableCell>
                <TableCell align="right">TP</TableCell>
                <TableCell align="right">SL</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {potentials.map((p, i) => (
                <TableRow key={String(p.id)}>
                  <TableCell>{Number(p.priority ?? i + 1)}</TableCell>
                  <TableCell>{String(p.symbol)}</TableCell>
                  <TableCell>{String(p.gainerRank)}</TableCell>
                  <TableCell align="right">{money(p.entryPrice)}</TableCell>
                  <TableCell align="right">{String(p.qualityScore)}</TableCell>
                  <TableCell align="right">{money(p.currentPrice)}</TableCell>
                  <TableCell align="right">{Number(p.distancePct).toFixed(2)}%</TableCell>
                  <TableCell align="right">{String(p.plannedQuantity)}</TableCell>
                  <TableCell align="right">{money(p.plannedNotional)}</TableCell>
                  <TableCell align="right">{money(p.estimatedMargin)}</TableCell>
                  <TableCell align="right">{money(p.takeProfitPrice)}</TableCell>
                  <TableCell align="right">{money(p.stopLossPrice)}</TableCell>
                  <TableCell><Chip size="small" label={String(p.status)} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={800} gutterBottom>Permanently excluded resistances</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Blacklisted after a SHORT from that zone hit its stop loss. These cannot generate new entries. No reactivation control.
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Symbol</TableCell>
                <TableCell align="right">Zone</TableCell>
                <TableCell align="right">SL exec</TableCell>
                <TableCell>When</TableCell>
                <TableCell align="right">Realized</TableCell>
                <TableCell>Reason</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {exclusions.map((e) => (
                <TableRow key={String(e.id)}>
                  <TableCell>{String(e.symbol)}</TableCell>
                  <TableCell align="right">{money(e.zoneLower)}–{money(e.zoneUpper)}</TableCell>
                  <TableCell align="right">{money(e.stopLossExecPrice)}</TableCell>
                  <TableCell>{e.stopLossExecutedAt != null ? new Date(String(e.stopLossExecutedAt)).toLocaleString() : '—'}</TableCell>
                  <TableCell align="right" sx={{ color: pnlColor(e.realizedPnl) }}>{money(e.realizedPnl)}</TableCell>
                  <TableCell>{String(e.reason)}</TableCell>
                </TableRow>
              ))}
              {exclusions.length === 0 && (
                <TableRow><TableCell colSpan={6}>No permanent exclusions.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </Box>
  );
}
