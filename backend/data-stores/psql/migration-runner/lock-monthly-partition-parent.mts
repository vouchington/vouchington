import type { QueryExecutor } from '../types.mts'
import { lockCopyrightMonthlyParent } from './lock-copyright-partition-parent.mts'

export class UnsupportedMonthlyPartitionLockError extends Error {
  readonly code = 'unsupported_monthly_partition_parent'
  readonly target: string

  constructor(target: string) {
    super(`Unsupported monthly partition parent table: ${target}`)
    this.name = 'UnsupportedMonthlyPartitionLockError'
    this.target = target
  }
}

async function lockCrawlMonthlyParent(
  transaction: QueryExecutor,
  table: string,
  useNowait: boolean,
): Promise<boolean> {
  switch (table) {
    case 'crawl_chunks':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE crawl_chunks IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE crawl_chunks IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'crawls':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE crawls IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE crawls IN ACCESS EXCLUSIVE MODE',
      )
      return true
    case 'rss_feed_crawls':
      await transaction(
        useNowait
          ? '/* cleanupPartitions:lockParent */ LOCK TABLE rss_feed_crawls IN ACCESS EXCLUSIVE MODE NOWAIT'
          : '/* cleanupPartitions:lockParent */ LOCK TABLE rss_feed_crawls IN ACCESS EXCLUSIVE MODE',
      )
      return true
    default:
      return false
  }
}

export async function lockMonthlyPartitionParent(
  transaction: QueryExecutor,
  table: string,
  useNowait: boolean,
): Promise<void> {
  if (await lockCrawlMonthlyParent(transaction, table, useNowait)) return
  if (await lockCopyrightMonthlyParent(transaction, table, useNowait)) return
  throw new UnsupportedMonthlyPartitionLockError(table)
}
