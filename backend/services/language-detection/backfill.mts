import { readKeysetPages } from '@vouchington/postgres'
import { getLanguageDetectionWorkLimit } from './work-limits.mts'
import { read } from '@data-stores/psql'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Keyset pages of eligible IDs after `afterId`, up to the sweep's UUIDv7 fence. Each page is its own
 * query, so no connection is held while the caller detects, saves results or saves progress.
 */
async function* readIdPages(
  select: () => SQLStatement,
  entityIds: readonly string[] | undefined,
  afterId: string | undefined,
  maxRows: number,
  sweepStartedAt: string,
): AsyncGenerator<string[], void, unknown> {
  const sweepEndId = getMaxUuidv7ForDate(new Date(sweepStartedAt))
  const pages = readKeysetPages<{ id: string }>({
    batchSize: getLanguageDetectionWorkLimit('backfill_batch_size'),
    maxRows,
    readPage: async (last, limit) => {
      const query = select()
      if (entityIds) query.append(sql` AND id = ANY(${entityIds}::uuid[])`)
      const pageAfter = last?.id ?? afterId
      if (pageAfter) query.append(sql` AND id > ${pageAfter}::uuid`)
      query.append(sql` AND id <= ${sweepEndId}::uuid`)
      query.append(sql` ORDER BY id LIMIT ${limit}`)
      const { rows } = await read<{ id: string }>(query)
      return rows
    },
  })
  for await (const rows of pages) yield rows.map(row => row.id)
}

/**
 * Streams post IDs eligible for language detection.
 * Idempotent: runBatch skips rows whose saved input key still matches current content.
 */
export function streamPostsNeedingLanguageDetection(
  entityIds?: readonly string[],
  afterId?: string,
  maxRows = getLanguageDetectionWorkLimit('backfill_max_rows_per_run'),
  sweepStartedAt = new Date().toISOString(),
): AsyncGenerator<string[], void, unknown> {
  return readIdPages(
    () => sql`/* streamPostsNeedingLanguageDetection */
        SELECT id FROM posts
        WHERE deleted_at IS NULL
      `,
    entityIds,
    afterId,
    maxRows,
    sweepStartedAt,
  )
}

/**
 * Streams rss_feed_item IDs eligible for language detection.
 */
export function streamRssFeedItemsNeedingLanguageDetection(
  entityIds?: readonly string[],
  afterId?: string,
  maxRows = getLanguageDetectionWorkLimit('backfill_max_rows_per_run'),
  sweepStartedAt = new Date().toISOString(),
): AsyncGenerator<string[], void, unknown> {
  return readIdPages(
    () => sql`/* streamRssFeedItemsNeedingLanguageDetection */
        SELECT id FROM rss_feed_items
        WHERE deleted_at IS NULL
      `,
    entityIds,
    afterId,
    maxRows,
    sweepStartedAt,
  )
}

/**
 * Streams crawl IDs eligible for language detection.
 * Only selects completed crawls that have saved detector input — placeholder
 * rows created by createCrawl() have empty inputs and null completed_at.
 */
export function streamCrawlsNeedingLanguageDetection(
  entityIds?: readonly string[],
  afterId?: string,
  maxRows = getLanguageDetectionWorkLimit('backfill_max_rows_per_run'),
  sweepStartedAt = new Date().toISOString(),
): AsyncGenerator<string[], void, unknown> {
  return readIdPages(
    () => sql`/* streamCrawlsNeedingLanguageDetection */
        SELECT id FROM crawls
        WHERE completed_at IS NOT NULL
          AND (
            markdown != ''
            OR COALESCE(title, '') != ''
            OR COALESCE(language, '') != ''
          )
      `,
    entityIds,
    afterId,
    maxRows,
    sweepStartedAt,
  )
}

/**
 * Streams community IDs eligible for language detection.
 */
export function streamCommunitiesNeedingLanguageDetection(
  entityIds?: readonly string[],
  afterId?: string,
  maxRows = getLanguageDetectionWorkLimit('backfill_max_rows_per_run'),
  sweepStartedAt = new Date().toISOString(),
): AsyncGenerator<string[], void, unknown> {
  return readIdPages(
    () => sql`/* streamCommunitiesNeedingLanguageDetection */
        SELECT id FROM communities
        WHERE deleted_at IS NULL
      `,
    entityIds,
    afterId,
    maxRows,
    sweepStartedAt,
  )
}

/**
 * Streams user IDs eligible for language detection on their bio.
 * Only users with a non-empty bio are worth detecting.
 */
export function streamUsersNeedingLanguageDetection(
  userIds?: readonly string[],
  afterId?: string,
  maxRows = getLanguageDetectionWorkLimit('backfill_max_rows_per_run'),
  sweepStartedAt = new Date().toISOString(),
): AsyncGenerator<string[], void, unknown> {
  return readIdPages(
    () => sql`/* streamUsersNeedingLanguageDetection */
        SELECT id FROM users
        WHERE markdown IS NOT NULL
          AND markdown != ''
          AND deleted_at IS NULL`,
    userIds,
    afterId,
    maxRows,
    sweepStartedAt,
  )
}

/**
 * Streams topic IDs eligible for language detection.
 */
export function streamTopicsNeedingLanguageDetection(
  entityIds?: readonly string[],
  afterId?: string,
  maxRows = getLanguageDetectionWorkLimit('backfill_max_rows_per_run'),
  sweepStartedAt = new Date().toISOString(),
): AsyncGenerator<string[], void, unknown> {
  return readIdPages(
    () => sql`/* streamTopicsNeedingLanguageDetection */
        SELECT id FROM topics
        WHERE deleted_at IS NULL
          AND merged_into_topic_id IS NULL
      `,
    entityIds,
    afterId,
    maxRows,
    sweepStartedAt,
  )
}
