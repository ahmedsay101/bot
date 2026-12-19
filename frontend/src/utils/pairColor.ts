const PAIR_PALETTE = [
  '#f59e0b',
  '#a78bfa',
  '#38bdf8',
  '#f472b6',
  '#a3e635',
  '#fb923c',
] as const;

export function pairColor(symbol: string, rankOrder: string[] = []): string {
  const ranked = rankOrder.indexOf(symbol);
  if (ranked >= 0) return PAIR_PALETTE[ranked % PAIR_PALETTE.length];
  let h = 0;
  for (let i = 0; i < symbol.length; i++) {
    h = Math.imul(h, 31) + symbol.charCodeAt(i);
  }
  return PAIR_PALETTE[Math.abs(h) % PAIR_PALETTE.length];
}
