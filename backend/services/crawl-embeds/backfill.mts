import { executeHandlerWithKeysetPages } from '@vouchington/postgres'
import { getCrawlEmbedsWorkLimit } from './work-limits.mts'
import { read } from '@data-stores/psql'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import onError from '@modules/on-error'
import { enqueueBulkCrawlEmbeds } from '@queues/crawl-embeds/enqueues'
import type { CrawlEmbedBackfillCursor, CrawlEmbedEntry } from '@queues/crawl-embeds/types'
import sql from 'sql-template-strings'
import { getOEmbedEndpointHostname } from './endpoint-hostname.mts'

type PendingCrawlRow = { id: string; oembed_url: string }

/**
 * One retained pass reads at most the configured number of pending crawls, a keyset page at a
 * time, so no connection is held while a page is enqueued. The cursor moves only after that.
 */
export async function backfillPendingCrawlEmbeds(
  savedCursor?: CrawlEmbedBackfillCursor,
  saveProgress: (cursor: CrawlEmbedBackfillCursor) => Promise<void> = async () => undefined,
  { crawlIds }: { crawlIds?: readonly string[] } = {},
): Promise<{ enqueued: number; hasMore: boolean }> {
  const cursor = savedCursor ?? { sweepStartedAt: new Date().toISOString() }
  if (!savedCursor) await saveProgress(cursor)
  const sweepEndId = getMaxUuidv7ForDate(new Date(cursor.sweepStartedAt))
  let enqueued = 0
  const { hasMore } = await executeHandlerWithKeysetPages<PendingCrawlRow>({
    batchSize: getCrawlEmbedsWorkLimit('backfill_batch_size'),
    maxRows: getCrawlEmbedsWorkLimit('backfill_max_rows_per_run'),
    readPage: (last, limit) =>
      readPendingCrawlEmbedPage(last?.id ?? cursor.afterId, sweepEndId, limit, crawlIds),
    handler: async rows => {
      const entries = toCrawlEmbedEntries(rows)
      if (entries.length > 0) await enqueueBulkCrawlEmbeds(entries)
      enqueued += entries.length
      // The last row read, not the last one enqueued: an invalid endpoint still advances.
      await saveProgress({ sweepStartedAt: cursor.sweepStartedAt, afterId: rows.at(-1)!.id })
    },
  })
  return { enqueued, hasMore }
}

export async function readPendingCrawlEmbedPage(
  afterId: string | undefined,
  sweepEndId: string,
  limit: number,
  crawlIds: readonly string[] | undefined,
): Promise<PendingCrawlRow[]> {
  const query = sql`/* readPendingCrawlEmbedPage */
    SELECT id, embed_oembed_url AS oembed_url
    FROM crawls
    WHERE embed_metadata IS NOT NULL
      AND embed_oembed_url IS NOT NULL
      AND embed_oembed_resolved_at IS NULL
      AND id <= ${sweepEndId}::uuid
  `
  if (afterId) query.append(sql` AND id > ${afterId}::uuid`)
  if (crawlIds) query.append(sql` AND id = ANY(${crawlIds}::uuid[])`)
  query.append(sql` ORDER BY id LIMIT ${limit}`)
  const { rows } = await read<PendingCrawlRow>(query)
  return rows
}

function toCrawlEmbedEntries(rows: PendingCrawlRow[]): CrawlEmbedEntry[] {
  const entries: CrawlEmbedEntry[] = []
  for (const row of rows) {
    const endpointHostname = getOEmbedEndpointHostname(row.oembed_url)
    if (endpointHostname) entries.push({ crawlId: row.id, endpointHostname })
    else onError(new Error(`crawl ${row.id} has an invalid oEmbed endpoint`))
  }
  return entries
}
