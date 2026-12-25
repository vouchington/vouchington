import { executeHandlerWithKeysetPages } from '@vouchington/postgres'
import {
  getCrawlerReferralLinksWorkLimit,
  resolveReferralCrawlPageLimits,
  type ReferralCrawlPageLimits,
} from './work-limits.mts'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { enqueueByHostname } from './dispatch-hostnames.mts'
import { enqueueCrawlReferralLinksDispatcher } from '@queues/crawl-referral-links/enqueues'

import { getMaxUuidv7ForDate } from '@modules/utils'
import type {
  ReferralCrawlDispatchData,
  ReferralCrawlDispatchCursor,
} from '@queues/crawl-referral-links/types'

type ScheduledReferralLinkDispatchOptions = {
  referralLinkIds?: readonly string[]
  cursor?: ReferralCrawlDispatchCursor
  urlId?: string
  saveProgress?: (data: ReferralCrawlDispatchData) => Promise<void>
  limits?: ReferralCrawlPageLimits
}

export async function dispatchReferralLinkCrawls(
  options: ScheduledReferralLinkDispatchOptions = {},
) {
  const CRAWLER_REFERRAL_LINKS_FAILURE_RETRY_HOURS =
    getCrawlerReferralLinksWorkLimit('failure_retry_hours')
  const limits = resolveReferralCrawlPageLimits(options.limits)
  const sweepStartedAt = options.cursor?.sweepStartedAt ?? new Date().toISOString()
  const scope = {
    ...(options.urlId && { urlId: options.urlId }),
    ...(options.referralLinkIds && { referralLinkIds: options.referralLinkIds }),
  }
  await options.saveProgress?.({ ...scope, cursor: { ...options.cursor, sweepStartedAt } })
  const upperId = getMaxUuidv7ForDate(new Date(sweepStartedAt))
  type DueLinkRow = {
    link_id: string
    url_id: string
    referral_program_id: string
    hostname_id: string
    hostname: string
    requests_per_second_limit: number | null
    due_at: string
    host_eligible: boolean
    retry_eligible: boolean
  }
  const cursorFor = (row: DueLinkRow): ReferralCrawlDispatchCursor => ({
    sweepStartedAt,
    ...(options.urlId
      ? { afterId: row.link_id }
      : { afterWork: { dueAt: row.due_at, id: row.link_id } }),
  })
  const readPage = async (lastRow: DueLinkRow | undefined, limit: number) => {
    const after = lastRow ? cursorFor(lastRow) : options.cursor
    const queryStatement = sql`/* dispatchReferralLinkCrawls */
      WITH due_candidates AS MATERIALIZED (
        SELECT id, url_id, referral_program_topic_id, last_crawl_failure_at,
               COALESCE(last_crawl_success_at, '-infinity'::timestamptz) AS due_at
        FROM user_referral_program_links
        WHERE id <= ${upperId}::uuid
          AND activated_at IS NOT NULL AND deactivated_at IS NULL AND deleted_at IS NULL
    `
    if (options.urlId) {
      queryStatement.append(sql` AND url_id = ${options.urlId}::uuid`)
      if (after?.afterId) queryStatement.append(sql` AND id > ${after.afterId}::uuid`)
    } else {
      queryStatement.append(sql` AND COALESCE(last_crawl_success_at, '-infinity'::timestamptz)
        < ${sweepStartedAt}::timestamptz - INTERVAL '7 days'`)
      if (after?.afterWork)
        queryStatement.append(sql` AND (COALESCE(last_crawl_success_at, '-infinity'::timestamptz), id)
          > (${after.afterWork.dueAt}::timestamptz, ${after.afterWork.id}::uuid)`)
    }
    if (options.referralLinkIds !== undefined)
      queryStatement.append(sql` AND id = ANY(${[...options.referralLinkIds]}::uuid[])`)
    queryStatement.append(
      options.urlId
        ? ' ORDER BY id'
        : " ORDER BY COALESCE(last_crawl_success_at, '-infinity'::timestamptz), id",
    )
    queryStatement.append(sql` LIMIT ${limit}
      ) SELECT c.id AS link_id, c.url_id, c.referral_program_topic_id AS referral_program_id, c.due_at::text AS due_at,
        h.id AS hostname_id, h.hostname, h.requests_per_second_limit,
        (h.is_crawlable AND NOT h.is_blocked) AS host_eligible,
        (c.last_crawl_failure_at IS NULL OR c.last_crawl_failure_at
          < ${sweepStartedAt}::timestamptz - ${CRAWLER_REFERRAL_LINKS_FAILURE_RETRY_HOURS}::integer * INTERVAL '1 hour') AS retry_eligible
      FROM due_candidates c JOIN urls u ON u.id = c.url_id JOIN url_hostnames h ON h.id = u.hostname_id`)
    queryStatement.append(options.urlId ? ' ORDER BY c.id' : ' ORDER BY c.due_at, c.id')
    return (await read<DueLinkRow>(queryStatement)).rows
  }

  let total = 0
  const result = await executeHandlerWithKeysetPages<DueLinkRow>({
    batchSize: limits.batchSize,
    maxRows: limits.maxRows,
    readPage,
    handler: async rows => {
      const eligible = rows.filter(
        row => row.host_eligible && (options.urlId || row.retry_eligible),
      )
      total += eligible.length
      await enqueueByHostname(eligible)
      await options.saveProgress?.({ ...scope, cursor: cursorFor(rows.at(-1)!) })
    },
  })
  const cursor = result.hasMore && result.lastRow ? cursorFor(result.lastRow) : undefined
  return { count: total, hasMore: result.hasMore, ...(cursor && { cursor }) }
}

/** Event fanout preserves its URL scope and bypasses scheduled crawl cooldowns. */
export async function enqueueReferralLinkCrawlsForUrlId(urlId: string) {
  const result = await dispatchReferralLinkCrawls({ urlId })
  if (result.hasMore && result.cursor)
    await enqueueCrawlReferralLinksDispatcher({ urlId, cursor: result.cursor })
  return { count: result.count, hasMore: result.hasMore }
}
