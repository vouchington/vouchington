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

async function lockCrawlMonthlyParent(transaction: QueryExecutor, table: string): Promise<boolean> {
  switch (table) {
    case 'crawl_chunks':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE crawl_chunks IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'crawls':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE crawls IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'rss_feed_crawls':
      await transaction(
        '/* cleanupPartitions:lockParent */ LOCK TABLE rss_feed_crawls IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

export function isSupportedMonthlyPartitionParent(table: string): boolean {
  return table === 'crawl_chunks' || table === 'crawls' || table === 'rss_feed_crawls'
}

export async function lockMonthlyPartitionParent(
  transaction: QueryExecutor,
  table: string,
): Promise<void> {
  if (await lockCrawlMonthlyParent(transaction, table)) return
  throw new UnsupportedMonthlyPartitionLockError(table)
}
