export const DRS_OCCUPYING_STATUSES = [
  'ORDER_SUBMITTING',
  'PENDING',
  'PARTIALLY_FILLED',
  'FILLED',
  'PROTECTED',
  'UNPROTECTED',
  'CLOSING',
] as const;

export function reservedSlotCount(statuses: string[]): number {
  const set = new Set<string>(DRS_OCCUPYING_STATUSES);
  return statuses.filter((s) => set.has(s)).length;
}

export function canReserveSlot(occupied: number, maxActive: number): boolean {
  return occupied < maxActive;
}
