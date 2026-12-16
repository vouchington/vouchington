import {
  assertSafeSqlIdentifier,
  parseMonthlyPartitionName,
} from '@vouchington/postgres/partitions'
import type { PartitionDropPolicy } from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'

export type PartitionDropRefusal = 'no-declared-retention' | 'inside-retention' | 'in-flight'
export type PartitionDropStatusReason = PartitionDropRefusal | 'check-pending'

export type PartitionDropCandidate = {
  table: string
  partition: string
  /** Exclusive upper bound of the partition's UUIDv7 key range. */
  upperBound: Date | null
}

export function getMonthlyPartitionUpperBound(table: string, partition: string): Date | null {
  const parsed = parseMonthlyPartitionName(partition)
  return parsed?.table === table ? new Date(Date.UTC(parsed.year, parsed.month, 1)) : null
}

export function getPartitionDropAgeRefusal(
  candidate: PartitionDropCandidate,
  policy: PartitionDropPolicy | undefined,
  referenceDate: Date,
): PartitionDropRefusal | null {
  const minimum = policy?.minimumRetentionDays
  if (!candidate.upperBound || !Number.isFinite(candidate.upperBound.getTime()))
    return 'no-declared-retention'
  if (!Number.isFinite(referenceDate.getTime())) return 'no-declared-retention'
  if (minimum == null || !Number.isFinite(minimum) || minimum < 0) return 'no-declared-retention'
  const cutoff = referenceDate.getTime() - minimum * 86_400_000
  return candidate.upperBound.getTime() > cutoff ? 'inside-retention' : null
}

/** Evaluate with the partition locked by the caller before irreversible DDL. */
export async function getPartitionDropRefusal(
  query: QueryExecutor,
  candidate: PartitionDropCandidate,
  policy: PartitionDropPolicy | undefined,
  referenceDate: Date,
): Promise<PartitionDropRefusal | null> {
  const ageRefusal = getPartitionDropAgeRefusal(candidate, policy, referenceDate)
  if (ageRefusal) return ageRefusal
  if (!policy) return 'no-declared-retention'

  const partition = assertSafeSqlIdentifier(candidate.partition)

  const inFlightPredicates = policy.inFlightPredicates ?? []
  async function hasInFlightAt(index: number): Promise<boolean> {
    const predicate = inFlightPredicates[index]
    if (!predicate) return false
    const { rows } = await query(`/* getPartitionDropRefusal:inFlight */
      SELECT 1 FROM ${partition} WHERE ${predicate} LIMIT 1`)
    return rows.length > 0 || hasInFlightAt(index + 1)
  }
  if (await hasInFlightAt(0)) return 'in-flight'
  return null
}
