/**
 * Query timing of one request, summed by annotation name. Queries overlap, so a sum of their
 * durations can exceed the request's wall time.
 */
export type RequestQueryStats = Map<string, { count: number; summedMs: number }>

/** Bounds the per-request map; names past the cap are summed together. */
export const MAX_REQUEST_QUERY_ANNOTATIONS = 64
export const OVERFLOW_QUERY_ANNOTATION = 'other'

export function addRequestQueryTiming(
  stats: RequestQueryStats,
  annotation: string | null,
  durationMs: number,
): void {
  let name = annotation || 'unannotated'
  if (!stats.has(name) && stats.size >= MAX_REQUEST_QUERY_ANNOTATIONS) {
    name = OVERFLOW_QUERY_ANNOTATION
  }
  const previous = stats.get(name) ?? { count: 0, summedMs: 0 }
  stats.set(name, { count: previous.count + 1, summedMs: previous.summedMs + durationMs })
}
