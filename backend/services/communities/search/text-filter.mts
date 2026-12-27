import { getNameWordLimit } from '@services/search-config'
import { nameMatches, nameRank } from '@modules/search-utils/name'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { CommunitySortMode } from '../search-types.mts'

function textMatch(search: string): SQLStatement {
  const limit = getNameWordLimit()
  const names = nameMatches('c.name', search, limit, {
    description: word => {
      const term = sql`plainto_tsquery('voucha_english', ${word})`
      return {
        match: sql`c.search_vector @@ `.append(term),
        stopWord: sql`numnode(`.append(term).append(') = 0'),
      }
    },
  })
  return sql`(`
    .append(names)
    .append(' OR ')
    .append(nameMatches('c.slug', search, limit))
    .append(')')
}

// Start sparse searches at the GIN indexes. Probe scores by key so a
// missing snapshot still gives a new community its zero score.
export function startCommunityTextCandidates(
  search: string,
  sort: CommunitySortMode,
  memberUserId?: string,
): SQLStatement {
  // Name and trending order do not need counts until the page is selected.
  const query =
    sort === 'name' || sort === 'trending'
      ? sql` WITH matches AS MATERIALIZED (SELECT c.id, c.name, relevance.tier`
      : sql` WITH candidate_communities AS MATERIALIZED (
      SELECT c.id, c.name, relevance.tier, counts.list_item_count, counts.member_count,
        counts.discovery_score, counts.virtual_subscription_count,
        counts.proxy_follow_count, counts.proxy_mute_count`
  const trending = sort === 'trending'
  if (trending) query.append(', trending.rank_score, trending.trending_score')
  if (memberUserId) {
    // Membership is selective. Keep the text check inside the keyed probe.
    query
      .append(sql` FROM community_members member_match JOIN LATERAL (
      SELECT c.* FROM communities c WHERE c.id = member_match.community_id
        AND c.deleted_at IS NULL AND `)
      .append(textMatch(search)).append(sql`
      LIMIT 1
    ) c ON member_match.user_id = ${memberUserId} AND member_match.removed_at IS NULL`)
  } else query.append(' FROM communities c')
  query
    .append(sql` CROSS JOIN LATERAL (SELECT `)
    .append(nameRank('c.name', search))
    .append(sql` AS tier) relevance`)
  if (sort !== 'name' && !trending)
    query.append(sql`
    CROSS JOIN LATERAL (
      SELECT c.id AS community_id, COALESCE(snapshot.member_count,0) AS member_count,
        COALESCE(snapshot.discovery_score,0) AS discovery_score,
        COALESCE(snapshot.virtual_subscription_count,0) AS virtual_subscription_count,
        snapshot.list_item_count, snapshot.proxy_follow_count, snapshot.proxy_mute_count
      FROM (VALUES (1)) AS anchor(n) LEFT JOIN mv_community_search_counts snapshot
        ON snapshot.community_id = c.id LIMIT 1
    ) counts`)
  if (trending)
    query.append(sql` JOIN LATERAL (
    SELECT id, rank_score, trending_score FROM mv_trending_communities
    WHERE id = c.id LIMIT 1
  ) trending ON TRUE`)
  query.append(' WHERE c.deleted_at IS NULL')
  if (!memberUserId) query.append(' AND ').append(textMatch(search))
  return query
}

export function appendMatchedPageCounts(query: SQLStatement, trending: boolean): void {
  query.append(sql`), candidate_communities AS MATERIALIZED (
    SELECT matches.id, matches.name, matches.tier, counts.member_count, counts.list_item_count,
      counts.virtual_subscription_count, counts.proxy_follow_count, counts.proxy_mute_count`)
  if (trending) query.append(', matches.rank_score, matches.trending_score')
  query.append(sql` FROM matches LEFT JOIN LATERAL (
    SELECT member_count, list_item_count, virtual_subscription_count, proxy_follow_count, proxy_mute_count
    FROM mv_community_search_counts WHERE community_id = matches.id LIMIT 1
  ) counts ON TRUE`)
}
