import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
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

export function DrsPage(): React.ReactElement {
  const { data, isLoading, error } = useDrsSnapshot();
  const [focus, setFocus] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);

  const resistances = (data?.resistances ?? []) as Array<Record<string, unknown>>;
  const belowThreshold = (data?.belowThreshold ?? []) as Array<Record<string, unknown>>;
  const potentials = (data?.potentials ?? []) as Array<Record<string, unknown>>;
  const positions = (data?.positions ?? []) as Array<Record<string, unknown>>;
  const exclusions = (data?.exclusions ?? []) as Array<Record<string, unknown>>;
  const chartSymbol = focus ?? data?.topGainers?.[0]?.symbol ?? null;
  const klines = useDrsKlines(chartSymbol);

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
  const orders = (selected?.orders as Array<Record<string, unknown>> | undefined) ?? [];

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
          <Typography variant="subtitle1" fontWeight={800} gutterBottom>
            Daily candlesticks {chartSymbol != null ? `· ${chartSymbol}` : ''}
          </Typography>
          {klines.isLoading && <LinearProgress sx={{ mb: 1 }} />}
          <DailyCandleChart
            candles={klines.data?.candles ?? []}
            zones={chartZones}
            mark={Number.isFinite(mark) ? mark : undefined}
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
          <Typography variant="subtitle1" fontWeight={800} gutterBottom>Active / reserved SHORT positions</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Click a row for fills, protection orders, and PnL detail.</Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Symbol</TableCell>
                <TableCell>Status</TableCell>
                <TableCell align="right">Avg entry</TableCell>
                <TableCell align="right">Qty</TableCell>
                <TableCell align="right">TP</TableCell>
                <TableCell align="right">SL</TableCell>
                <TableCell>Protection</TableCell>
                <TableCell align="right">uPnL</TableCell>
                <TableCell align="right">Realized</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {positions.map((p) => (
                <TableRow key={String(p.id)} hover onClick={() => setSelected(p)} sx={{ cursor: 'pointer' }}>
                  <TableCell>{String(p.symbol)}</TableCell>
                  <TableCell><Chip size="small" color={p.unprotected ? 'error' : 'default'} label={String(p.status)} /></TableCell>
                  <TableCell align="right">{money(p.avgEntryPrice ?? p.entryPrice)}</TableCell>
                  <TableCell align="right">{String(p.filledQuantity)}/{String(p.quantity)}</TableCell>
                  <TableCell align="right">{money(p.takeProfitPrice)}</TableCell>
                  <TableCell align="right">{money(p.stopLossPrice)}</TableCell>
                  <TableCell>
                    {p.unprotected
                      ? <Chip size="small" color="error" label="UNPROTECTED" />
                      : `${String(p.tpStatus ?? '—')} / ${String(p.slStatus ?? '—')}`}
                  </TableCell>
                  <TableCell align="right" sx={{ color: pnlColor(p.unrealizedPnl) }}>{money(p.unrealizedPnl)}</TableCell>
                  <TableCell align="right" sx={{ color: pnlColor(p.realizedPnl) }}>{money(p.realizedPnl)}</TableCell>
                </TableRow>
              ))}
              {positions.length === 0 && (
                <TableRow><TableCell colSpan={9}>No DRS positions yet.</TableCell></TableRow>
              )}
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

      <Dialog open={selected != null} onClose={() => setSelected(null)} maxWidth="md" fullWidth>
        <DialogTitle>
          {selected != null ? `${String(selected.symbol)} · ${String(selected.status)}` : 'Position'}
        </DialogTitle>
        <DialogContent>
          {selected != null && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
              <Grid container spacing={1.5}>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Avg entry</Typography><Typography>{money(selected.avgEntryPrice ?? selected.entryPrice)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Qty filled</Typography><Typography>{String(selected.filledQuantity)} / {String(selected.quantity)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Notional / margin</Typography><Typography>{money(selected.notional)} / {money(selected.margin)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Leverage</Typography><Typography>{String(selected.leverage)}x</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Take profit</Typography><Typography>{money(selected.takeProfitPrice)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Stop loss</Typography><Typography>{money(selected.stopLossPrice)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Unrealized</Typography><Typography color={pnlColor(selected.unrealizedPnl)}>{money(selected.unrealizedPnl)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Realized</Typography><Typography color={pnlColor(selected.realizedPnl)}>{money(selected.realizedPnl)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Fees / funding</Typography><Typography>{money(selected.fees)} / {money(selected.funding)}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Outcome</Typography><Typography>{String(selected.outcome ?? '—')}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Opened</Typography><Typography>{selected.openedAt != null ? new Date(String(selected.openedAt)).toLocaleString() : '—'}</Typography></Grid>
                <Grid item xs={6} md={3}><Typography variant="caption" color="text.secondary">Closed</Typography><Typography>{selected.closedAt != null ? new Date(String(selected.closedAt)).toLocaleString() : '—'}</Typography></Grid>
              </Grid>
              {selected.unprotected === true && <Alert severity="error">UNPROTECTED — TP/SL placement failed.</Alert>}
              {selected.errorMessage != null && String(selected.errorMessage).length > 0 && (
                <Alert severity="warning">{String(selected.errorMessage)}</Alert>
              )}
              <Typography variant="subtitle2" fontWeight={800}>Orders</Typography>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Role</TableCell>
                    <TableCell>Side</TableCell>
                    <TableCell>Pos side</TableCell>
                    <TableCell>Type</TableCell>
                    <TableCell align="right">Qty</TableCell>
                    <TableCell align="right">Price</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {orders.map((o) => (
                    <TableRow key={String(o.id ?? o.clientOrderId)}>
                      <TableCell>{String(o.role)}</TableCell>
                      <TableCell>{String(o.side)}</TableCell>
                      <TableCell>{String(o.positionSide)}</TableCell>
                      <TableCell>{String(o.type)}</TableCell>
                      <TableCell align="right">{String(o.filledQuantity ?? '0')} / {String(o.quantity)}</TableCell>
                      <TableCell align="right">{money(o.avgFillPrice ?? o.price ?? o.stopPrice)}</TableCell>
                      <TableCell>{String(o.status)}</TableCell>
                    </TableRow>
                  ))}
                  {orders.length === 0 && (
                    <TableRow><TableCell colSpan={7}>No nested orders on this snapshot row.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </Box>
          )}
        </DialogContent>
      </Dialog>
    </Box>
  );
}
