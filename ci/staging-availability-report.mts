// Turns the samples of ci/staging-availability.mts into its job summary.
export const FAILURE_LIST_LIMIT = 100

export type Problem = {
  startedAt: number
  route: string
  kind: string
  durationMs: number
  invalid: boolean
}

export type Sample = { route: string; durationMs: number; problem?: Problem }

export const formatProblem = ({ startedAt, route, kind, durationMs }: Problem): string =>
  `${new Date(startedAt).toISOString()} ${route} ${kind} ${Math.round(durationMs)}ms`

const percentile = (sorted: number[], fraction: number): number =>
  Math.round(sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? 0)

export function formatReport(routes: string[], samples: Sample[]): string {
  const rows = routes.map(route => {
    const own = samples.filter(sample => sample.route === route)
    const durations = own.map(sample => sample.durationMs).toSorted((a, b) => a - b)
    const failed = own.filter(sample => sample.problem && !sample.problem.invalid).length
    const invalid = own.filter(sample => sample.problem?.invalid).length
    return `| ${route} | ${own.length} | ${failed} | ${invalid} | ${percentile(durations, 0.5)} | ${percentile(durations, 0.95)} | ${percentile(durations, 1)} |`
  })
  const problems = samples
    .flatMap(sample => sample.problem ?? [])
    .toSorted((a, b) => a.startedAt - b.startedAt)
  const failed = problems.filter(problem => !problem.invalid).length
  const invalid = problems.length - failed
  const verdict = invalid
    ? `INVALID MEASUREMENT: ${invalid} requests got 401 or 429; ${failed} failed`
    : `${failed} of ${samples.length} requests failed`
  const omitted = problems.length - FAILURE_LIST_LIMIT
  return [
    '## Staging availability',
    '',
    verdict,
    '',
    '| Route | Requests | Failed | Invalid | p50 ms | p95 ms | Max ms |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    ...(problems.length > 0
      ? ['', '```text', ...problems.slice(0, FAILURE_LIST_LIMIT).map(formatProblem), '```']
      : []),
    ...(omitted > 0 ? [`${omitted} more not listed.`] : []),
    '',
  ].join('\n')
}
