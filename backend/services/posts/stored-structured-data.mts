/**
 * Submitted structured data as a read returns it once stored: null fields omitted, and a dated
 * experience defaults to day precision. A post without structured data is returned as it is.
 */
export function asStoredStructuredData(data: unknown): unknown {
  if (!data) return data
  const entries = Object.entries(data as object).filter(
    ([, value]) => value !== null && value !== undefined,
  )
  const stored: Record<string, unknown> = Object.fromEntries(entries)
  if (stored.application_date) stored.occurred_precision ??= 'day'
  return stored
}
