import { query } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import sql from 'sql-template-strings'

type FeedLookupResult = {
  id: string
  topic_id: string
  topic_slug: string
  resolved_feed_url: string
}

export function findExistingFeedByUrlId(
  rssFeedUrlId: string,
  options?: QueryOptions,
): Promise<FeedLookupResult | null> {
  return findExistingFeed({ rssFeedUrlId }, options)
}

export function findExistingFeedByUrl(
  url: string,
  options?: QueryOptions,
): Promise<FeedLookupResult | null> {
  return findExistingFeed({ url }, options)
}

/** Follow one live canonical feed and read the owner and URL of that same feed. */
async function findExistingFeed(
  lookup: { rssFeedUrlId: string } | { url: string },
  options?: QueryOptions,
): Promise<FeedLookupResult | null> {
  const urlId = 'rssFeedUrlId' in lookup ? lookup.rssFeedUrlId : null
  const url = 'url' in lookup ? lookup.url : null
  const { rows } = await query<FeedLookupResult>(
    sql`/* findExistingFeed */
      SELECT COALESCE(canonical.id, rf.id) AS id,
        owner.id AS topic_id, owner.slug AS topic_slug, resolved.url AS resolved_feed_url
      -- no-mistakes-disable-next-line postgres-required-predicates: omit owner.deleted_at IS NULL because soft-deleted owners still reserve feed URLs during initial lookup and conflict recovery.
      FROM rss_feeds rf
      LEFT JOIN rss_feeds canonical ON canonical.id = rf.canonical_rss_feed_id
        AND canonical.deleted_at IS NULL
      JOIN topics owner ON owner.id = COALESCE(canonical.topic_id, rf.topic_id)
        AND owner.merged_into_topic_id IS NULL
      JOIN urls resolved ON resolved.id = COALESCE(canonical.rss_feed_url_id, rf.rss_feed_url_id)
      WHERE rf.rss_feed_url_id = COALESCE(${urlId}::uuid, (SELECT id FROM urls WHERE url = ${url}))
        AND rf.deleted_at IS NULL
      LIMIT 1`,
    { ...options, readOnly: options?.readOnly ?? true },
  )
  return rows[0] ?? null
}
