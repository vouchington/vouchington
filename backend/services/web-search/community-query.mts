import {
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from '@modules/feed-query-builders'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import type { BasicUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import { getSearchSetting } from './config.mts'
import { communitySignals } from './community-signals.mts'
import { followingSignals } from './following-signals.mts'
import { siteFilterSql } from './site-filter.mts'

export type CommunityLinksQueryParams = {
  /** `following` names who endorsed each link; `community` counts everyone and names nobody. */
  scope: 'community' | 'following'
  random?: { previous: string | null }
  mostVouched: boolean
  cursorCount: number | null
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
 * Links members endorsed, one row per canonical URL. The time window bounds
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
      `)
    .append(
      params.random ? sql` WHERE signal = 'vouched'` : indirectSignals(currentUser, params.scope),
    )
    .append(sql`
    ),
    canonical_signals AS (
      SELECT COALESCE(source.canonical_url_id, source.id) AS url_id,
        signal.user_id, signal.signal, signal.at
      FROM url_signals signal
      JOIN urls source ON source.id = signal.url_id
      `)
    .append(communityBlockFilter(currentUser, params.scope))
    .append(linkRows(params))
    .append(siteFilterSql(params.reversedSite))
    .append(params.text === '' ? sql`` : textFilterSql(params))
  return params.random
    ? randomPage(statement, currentUser, params.random.previous)
    : orderedPage(statement, params)
}

function indirectSignals(currentUser: BasicUser | null, scope: CommunityLinksQueryParams['scope']) {
  return sql`UNION ALL
      SELECT signal.url_id, signal.user_id, signal.signal, signal.at
      FROM post_links signal
      JOIN posts post ON post.id = signal.post_id
      JOIN posts root_post ON root_post.id = `
    .append(scope === 'community' ? sql`signal.root_id` : sql`COALESCE(post.root_post_id, post.id)`)
    .append(sql`
      WHERE post.post_type <> 'topic_recommendation' AND `)
    .append(scope === 'following' ? hidesAnonymousAuthorSql() : sql``)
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
}

function communityBlockFilter(
  currentUser: BasicUser | null,
  scope: CommunityLinksQueryParams['scope'],
) {
  return currentUser && scope === 'community'
    ? sql`WHERE signal.signal <> 'vouched' OR NOT EXISTS (
        SELECT 1 FROM relation__user__block__user b WHERE b.deleted_at IS NULL AND
        ((b.subject_id = ${currentUser.id} AND b.object_id=signal.user_id) OR (b.object_id=${currentUser.id} AND b.subject_id=signal.user_id))
      )`
    : sql``
}

// Keep identities inside the aggregate only. Community exposes signal kinds, never people.
function linkRows(params: CommunityLinksQueryParams) {
  return sql`
    ),
    links AS (
      SELECT url_id, (EXTRACT(EPOCH FROM MAX(at)) * 1000000)::bigint AS activity,
        (COUNT(DISTINCT user_id) FILTER (WHERE signal='vouched'))::int AS count,
        jsonb_agg(DISTINCT jsonb_build_object('signal', signal, 'user_id', CASE WHEN ${params.scope === 'following'} THEN user_id END)) AS signals
      FROM canonical_signals
      GROUP BY url_id
    )
    `.append(params.random ? sql`, candidates AS MATERIALIZED (` : sql``)
    .append(sql`SELECT links.url_id, links.count, links.activity::text AS activity, links.signals
    FROM links
    JOIN urls ON urls.id = links.url_id
    JOIN url_hostnames ON url_hostnames.id = urls.hostname_id
    WHERE NOT url_hostnames.is_blocked`)
}

function randomPage(
  statement: SQLStatement,
  currentUser: BasicUser | null,
  previous: string | null,
) {
  return statement.append(
    currentUser
      ? sql`
    AND NOT EXISTS (
      SELECT 1 FROM relation__user__vouch__url v JOIN urls a ON a.id=v.object_id
      WHERE v.subject_id=${currentUser.id} AND v.deleted_at IS NULL
        AND COALESCE(a.canonical_url_id,a.id)=links.url_id
    )`
      : sql``,
  ).append(sql`
    ORDER BY (links.url_id IS DISTINCT FROM ${previous}::uuid) DESC,links.activity DESC,links.url_id DESC
    LIMIT ${getSearchSetting('random_cap')}
    ) SELECT * FROM candidates
    ORDER BY (url_id IS DISTINCT FROM ${previous}::uuid) DESC, random() LIMIT 1`)
}

function orderedPage(statement: SQLStatement, params: CommunityLinksQueryParams) {
  return statement
    .append(
      params.cursorActivity === null
        ? sql``
        : params.mostVouched
          ? sql` AND (links.count,links.activity,links.url_id)<(${params.cursorCount}::bigint,${params.cursorActivity}::bigint,${params.cursorId}::uuid)`
          : sql` AND (links.activity, links.url_id)
            < (${params.cursorActivity}::bigint, ${params.cursorId}::uuid)`,
    )
    .append(sql`
    ORDER BY `)
    .append(params.mostVouched ? sql`links.count DESC,` : sql``)
    .append(sql`links.activity DESC, links.url_id DESC
    LIMIT ${params.fetchLimit}`)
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
