export function readerEmptyPageLimit(value: string | undefined): number {
  const limit = Number(value)
  return Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 10) : 5
}
