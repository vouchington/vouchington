import type { QueryExecutor } from '../types.mts'

export class UnsupportedMonthlyPartitionLockError extends Error {
  readonly code = 'unsupported_monthly_partition_parent'
  readonly target: string

  constructor(target: string) {
    super(`Unsupported monthly partition parent table: ${target}`)
    this.name = 'UnsupportedMonthlyPartitionLockError'
    this.target = target
  }
}

const supportedParents = ['crawl_chunks', 'crawls', 'rss_feed_crawls'] as const

export async function lockMonthlyPartitionParent(
  transaction: QueryExecutor,
  table: string,
  lockTimeoutMs: number,
): Promise<void> {
  const parent = supportedParents.find(entry => entry === table)
  if (!parent) throw new UnsupportedMonthlyPartitionLockError(table)
  await transaction(
    "/* cleanupPartitions:lockBudget */ SELECT set_config('lock_timeout', $1, true)",
    [`${lockTimeoutMs}ms`],
  )
  await transaction(
    `/* cleanupPartitions:lockParent */ LOCK TABLE ${parent} IN ACCESS EXCLUSIVE MODE`,
  )
}
