import { enqueueBulkCrawlHostname } from '@queues/crawl-dispatch/enqueues/hostnames'
import type { CrawlHostnameDispatchCursor } from '@queues/crawl-dispatch/types'
import { getCrawlHostnameDispatchLimits } from './work-limits.mts'
import {
  getCrawlHostnameCandidates,
  getNextCrawlHostnameBucket,
} from './hostname-dispatch-candidates.mts'

/** Hourly bounded sweep of never-swept and overdue hostnames, resumed from the retained job. */
export const dispatchCrawlHostnames = async (
  saved?: CrawlHostnameDispatchCursor,
  saveProgress?: (cursor: CrawlHostnameDispatchCursor) => Promise<void>,
  pageSize?: number,
) => {
  const limits = getCrawlHostnameDispatchLimits()
  const maxRows = Math.min(pageSize ?? limits.maxRows, limits.maxRows)
  let cursor: CrawlHostnameDispatchCursor = saved ?? {
    sweepStartedAt: new Date().toISOString(),
    rangeLimit: limits.batchSize,
    afterBucketDays: -32769,
  }
  await saveProgress?.(cursor)
  let count = 0
  let probes = 0
  while (count + probes < maxRows) {
    // oxlint-disable-next-line no-await-in-loop -- each page advances the retained index position after its enqueue succeeds
    const page = await dispatchHostnamePage(
      cursor,
      Math.min(cursor.rangeLimit, limits.batchSize, maxRows - count - probes),
      saveProgress,
    )
    cursor = page.cursor
    count += page.count
    probes += page.probes
    if (page.complete) return { count, hasMore: false }
    if (cursor.failingProbe) return { count, hasMore: true }
  }
  return { count, hasMore: true }
}

async function dispatchHostnamePage(
  saved: CrawlHostnameDispatchCursor,
  remaining: number,
  saveProgress?: (cursor: CrawlHostnameDispatchCursor) => Promise<void>,
) {
  let cursor = saved
  let probes = 0
  let pageRemaining = remaining
  if (cursor.bucketDays === undefined) {
    const bucketDays = await getNextCrawlHostnameBucket(cursor.afterBucketDays)
    probes = 1
    if (bucketDays === undefined) return { cursor, count: 0, probes, complete: true }
    cursor = { ...cursor, bucketDays }
    await saveProgress?.(cursor)
    pageRemaining--
    if (pageRemaining === 0) return { cursor, count: 0, probes, complete: false }
  }
  const rows = await getCrawlHostnameCandidates(
    { ...cursor, bucketDays: cursor.bucketDays! },
    pageRemaining,
  )
  let enqueued = 0
  let consumed = 0
  if (!rows.length && !cursor.failingProbe) {
    cursor = {
      sweepStartedAt: cursor.sweepStartedAt,
      rangeLimit: cursor.rangeLimit,
      afterBucketDays: cursor.bucketDays!,
    }
  } else {
    const { failingProbe, ...position } = cursor
    const next: CrawlHostnameDispatchCursor = position
    // If the pending host left the bucket or became ineligible, continue after it.
    if (!rows.length && failingProbe) next.afterId = failingProbe.hostnameId
    const hostnameIds: string[] = []
    for (const row of rows) {
      consumed++
      if (row.is_due === null) {
        next.failingProbe = { hostnameId: row.id, ...row.failingAfter }
        break
      }
      next.afterId = row.id
      if (row.has_url && row.is_due) hostnameIds.push(row.id)
    }
    enqueued = hostnameIds.length
    if (hostnameIds.length) await enqueueBulkCrawlHostname(hostnameIds)
    cursor = next
  }
  await saveProgress?.(cursor)
  return { cursor, count: enqueued, probes: probes + consumed - enqueued, complete: false }
}
