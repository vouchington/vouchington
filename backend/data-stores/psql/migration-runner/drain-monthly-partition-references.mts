import {
  assertSafeSqlIdentifier,
  parseMonthlyPartitionName,
  timestampToUuidv7LowerBound,
} from '@vouchington/postgres/partitions'
import type { QueryExecutor } from '../types.mts'
import { buildDrainStatements } from './drain-monthly-partition-sql.mts'
import type { PartitionDropCandidate } from './partition-drop-guard.mts'

export const DEFAULT_DRAIN_BATCH_SIZE = 1_000
export const MAX_DRAIN_BATCH_SIZE = 5_000
export const DEFAULT_DRAIN_MAX_BATCHES = 10
export const MAX_DRAIN_MAX_BATCHES = 50

export type DrainMonthlyPartitionReferencesOptions = {
  batchSize?: number
  maxBatches?: number
}

export type DrainMonthlyPartitionReferencesResult = {
  pending: boolean
  affectedRows: number
  batchesRun: number
}

type DrainRow = { has_more: boolean; affected: number }

export function hasPreDetachReferenceDrain(table: string): boolean {
  return table === 'crawl_chunks' || table === 'crawls'
}

function assertBoundedPositiveInteger(name: string, value: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new RangeError(`${name} must be a positive safe integer <= ${max}`)
  }
  return value
}

/**
 * Clears inbound FK references for a retiring crawl partition in bounded, unlocked batches
 * ahead of the final locked detach transaction.
 */
export async function drainMonthlyPartitionReferences(
  query: QueryExecutor,
  candidate: PartitionDropCandidate,
  options: DrainMonthlyPartitionReferencesOptions = {},
): Promise<DrainMonthlyPartitionReferencesResult> {
  if (!hasPreDetachReferenceDrain(candidate.table)) {
    return { pending: false, affectedRows: 0, batchesRun: 0 }
  }
  const batchSize = assertBoundedPositiveInteger(
    'batchSize',
    options.batchSize ?? DEFAULT_DRAIN_BATCH_SIZE,
    MAX_DRAIN_BATCH_SIZE,
  )
  const maxBatches = assertBoundedPositiveInteger(
    'maxBatches',
    options.maxBatches ?? DEFAULT_DRAIN_MAX_BATCHES,
    MAX_DRAIN_MAX_BATCHES,
  )
  const table = assertSafeSqlIdentifier(candidate.table) as 'crawl_chunks' | 'crawls'
  const partition = assertSafeSqlIdentifier(candidate.partition)
  const parsed = parseMonthlyPartitionName(partition)
  if (
    !parsed ||
    parsed.table !== table ||
    candidate.upperBound?.getTime() !== Date.UTC(parsed.year, parsed.month, 1)
  ) {
    throw new Error(`Invalid drain range for ${partition}`)
  }

  const fromId = timestampToUuidv7LowerBound(Date.UTC(parsed.year, parsed.month - 1, 1))
  const toId = timestampToUuidv7LowerBound(Date.UTC(parsed.year, parsed.month, 1))
  const statements = buildDrainStatements(table, partition)
  const params = [fromId, toId, batchSize]

  async function runAt(
    stepIndex: number,
    affectedRows: number,
    batchesRun: number,
  ): Promise<DrainMonthlyPartitionReferencesResult> {
    const statement = statements[stepIndex]
    if (!statement) return { pending: false, affectedRows, batchesRun }
    const { rows } = await query<DrainRow>(statement, params)
    const row = rows[0]
    const nextAffected = affectedRows + (row?.affected ?? 0)
    const nextBatches = batchesRun + 1
    const hasMore = row?.has_more ?? false
    if (nextBatches >= maxBatches) {
      const remainingSteps = stepIndex + 1 < statements.length
      return {
        pending: hasMore || remainingSteps,
        affectedRows: nextAffected,
        batchesRun: nextBatches,
      }
    }
    return runAt(hasMore ? stepIndex : stepIndex + 1, nextAffected, nextBatches)
  }

  return runAt(0, 0, 0)
}
