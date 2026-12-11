import { type ExplainResult, getExplainResultIdentity } from '@vouchington/explain-plan'
import bufferBaseline from './buffer-baseline.json' with { type: 'json' }
import { buffersPerReturnedRow } from './plan-work.mts'

const DEFAULT_BUFFERS_PER_RETURNED_ROW = 128
const EXCESSIVE_BUFFER_MULTIPLIER = 4
type BufferBaseline = Readonly<Record<string, { measured: number; reason: string }>>

export function assertBufferBudget(
  results: readonly ExplainResult[],
  repeatedResults: readonly ExplainResult[],
  baseline: BufferBaseline = bufferBaseline,
): void {
  const repeated = new Map(
    repeatedResults.map(result => [
      getExplainResultIdentity(result),
      buffersPerReturnedRow(result),
    ]),
  )
  const failures: string[] = []
  const stale: string[] = []
  for (const result of results) {
    const identity = getExplainResultIdentity(result)
    const first = buffersPerReturnedRow(result)
    const second = repeated.get(identity)
    if (second === undefined) throw new Error(`Missing repeated buffer capture for ${identity}`)
    repeated.delete(identity)
    const recorded = baseline[identity]
    if (recorded && Math.max(first, second) <= DEFAULT_BUFFERS_PER_RETURNED_ROW)
      stale.push(identity)
    const bound = Math.max(DEFAULT_BUFFERS_PER_RETURNED_ROW, recorded?.measured ?? 0)
    const limit = bound * EXCESSIVE_BUFFER_MULTIPLIER
    // One resample can choose a different plan. Require excess work on both captures.
    if (Math.min(first, second) > limit) {
      failures.push(
        `${identity} used ${first.toFixed(2)} and ${second.toFixed(2)} shared buffers per returned row (limit ${limit})`,
      )
    }
  }
  if (repeated.size)
    throw new Error(`Unexpected repeated buffer captures: ${[...repeated.keys()].join(', ')}`)
  const reports: string[] = []
  if (failures.length) reports.push(`EXPLAIN buffer budget exceeded:\n${failures.join('\n')}`)
  if (stale.length)
    reports.push(`EXPLAIN buffer baseline changed: stale [${stale.toSorted().join(', ')}]`)
  if (reports.length) throw new Error(reports.join('\n'))
}
