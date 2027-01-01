import {
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from '@modules/feed-query-builders'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import type { BasicUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import { communitySignals } from './community-signals.mts'
import { followingSignals } from './following-signals.mts'
import { siteFilterSql } from './site-filter.mts'

export type CommunityLinksQueryParams = {
  /** `following` names who endorsed each link; `community` counts everyone and names nobody. */
  scope: 'community' | 'following'
  text: string
  likeQuery: string
  /** `reversed_hostname` of the site filter. */
  reversedSite: string | null
  /** Oldest activity read, as a date and as the UUIDv7 lower bound for the same moment. */
  cutoff: Date
  cutoffId: string
  fetchLimit: number
  /** Resume after this link: microseconds of its newest activity, then its URL id. */
  cursorActivity: string | null
  cursorId: string | null
}

/**
 * Links members endorsed, one row per canonical URL, newest activity first. The time window bounds
 * the activity read. Saves, reads, hides and private sends are never read: they are private.
 */
export function buildCommunityLinksQuery(
  currentUser: BasicUser | null,
  params: CommunityLinksQueryParams,
): SQLStatement {
  const statement = sql`/* searchCommunityLinks */ WITH `
    .append(
      params.scope === 'following' && currentUser
        ? followingSignals(currentUser, params)
        : communitySignals(params),
    )
    .append(sql`,
    url_signals AS (
      SELECT url_id, user_id, signal, at FROM direct_signals
      UNION ALL
      SELECT signal.url_id, signal.user_id, signal.signal, signal.at
      FROM post_links signal
      JOIN posts post ON post.id = signal.post_id
      JOIN posts root_post ON root_post.id = COALESCE(post.root_post_id, post.id)
      WHERE post.post_type <> 'topic_recommendation' AND `)
    .append(params.scope === 'following' ? hidesAnonymousAuthorSql() : sql``)
    .append(
      currentUser
        ? buildViewerPostDiscoveryEligibilityFilter('post', 'root_post', {
            currentUserId: currentUser.id,
            isAdministrator: currentUser.roles.includes('administrator'),
          })
        : buildPublicPostEligibilityFilter('post', 'root_post'),
    )
    .append(sql`
      UNION ALL
      SELECT item.url_id, signal.user_id, signal.signal, signal.at
      FROM item_signals signal
      JOIN rss_feed_items item ON item.id = signal.item_id
      WHERE item.deleted_at IS NULL AND `)
    .append(itemHasDiscoverableSourceSql('item.id'))
    .append(sql`
    ),
    canonical_signals AS (
      SELECT COALESCE(source.canonical_url_id, source.id) AS url_id,
        signal.user_id, signal.signal, signal.at
      FROM url_signals signal
      JOIN urls source ON source.id = signal.url_id
    ),
    links AS (
      SELECT url_id, (EXTRACT(EPOCH FROM MAX(at)) * 1000000)::bigint AS activity,
        jsonb_agg(DISTINCT jsonb_build_object('signal', signal, 'user_id', user_id)) AS signals
      FROM canonical_signals
      GROUP BY url_id
    )
    SELECT links.url_id, links.activity::text AS activity, links.signals
    FROM links
    JOIN urls ON urls.id = links.url_id
    JOIN url_hostnames ON url_hostnames.id = urls.hostname_id
    WHERE NOT url_hostnames.is_blocked`)
    .append(siteFilterSql(params.reversedSite))
    .append(params.text === '' ? sql`` : textFilterSql(params))
    .append(
      params.cursorActivity === null
        ? sql``
        : sql` AND (links.activity, links.url_id)
            < (${params.cursorActivity}::bigint, ${params.cursorId}::uuid)`,
    ).append(sql`
    ORDER BY links.activity DESC, links.url_id DESC
    LIMIT ${params.fetchLimit}`)
  return statement
}

/** An author's own upvote or list entry would name who wrote their anonymous post. */
function hidesAnonymousAuthorSql(): SQLStatement {
  return sql`(NOT post.is_anonymous OR post.created_by_id IS DISTINCT FROM signal.user_id) AND `
}

/** Matches the address, or the text of a crawled page. */
function textFilterSql({ text, likeQuery }: CommunityLinksQueryParams): SQLStatement {
  return sql` AND (
    urls.url ILIKE ${likeQuery}
    OR EXISTS (
      SELECT 1
      FROM crawls
      JOIN crawl_chunks ON crawl_chunks.crawl_id = crawls.id
      WHERE crawls.url_id = urls.id
        AND crawls.response_status_code = 200
        AND crawls.network_error IS NULL
        AND crawl_chunks.search_vector @@ websearch_to_tsquery('voucha_english', ${text})
    )
  )`
}
