import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Whether the crawl embed backfill would still select this crawl (same predicate). */
export async function isCrawlEmbedBackfillCandidate(crawlId: string): Promise<boolean> {
  const { rows } = await read(sql`/* isCrawlEmbedBackfillCandidate */
    SELECT id FROM crawls
    WHERE id = ${crawlId}
      AND embed_metadata IS NOT NULL
      AND embed_oembed_url IS NOT NULL
      AND embed_oembed_resolved_at IS NULL
  `)
  return rows.length > 0
}

/** Resolves crawls the way the resolve job does, which takes them out of the backfill's filter. */
export async function markTestCrawlEmbedsResolved(crawlIds: readonly string[]): Promise<void> {
  await write(sql`/* markTestCrawlEmbedsResolved */
    UPDATE crawls SET embed_oembed_resolved_at = NOW() WHERE id = ANY(${crawlIds}::uuid[])
  `)
}

/** A backlog of crawls waiting on oEmbed enrichment, for EXPLAIN volume. */
export async function insertTestPendingCrawlEmbeds(
  urlId: string,
  count: number,
): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* insertTestPendingCrawlEmbeds */
    INSERT INTO crawls (url_id, response_status_code, markdown, completed_at, embed_metadata, embed_oembed_url)
    SELECT ${urlId}::uuid, 200, '', NOW(), '{"kind":"article"}'::jsonb, 'https://api.example.test/oembed'
    FROM generate_series(1, ${count})
    RETURNING id
  `)
  await write(sql`/* insertTestPendingCrawlEmbeds:analyze */ ANALYZE crawls`)
  return rows.map(row => row.id).toSorted()
}

export async function deleteTestPendingCrawlEmbeds(crawlIds: readonly string[]): Promise<void> {
  await write(sql`/* deleteTestPendingCrawlEmbeds */
    DELETE FROM crawls WHERE id = ANY(${crawlIds}::uuid[])
  `)
  await write(sql`/* deleteTestPendingCrawlEmbeds:analyze */ ANALYZE crawls`)
}
