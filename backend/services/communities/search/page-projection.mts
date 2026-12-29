import { activeBanColumn } from '../viewer-columns.mts'
import sql from 'sql-template-strings'
import { communityColumns } from '../columns.mts'
import type { CommunitySortMode } from '../search-types.mts'
import { buildCommunityImagePlacementSelect } from './image-placements.mts'
import { communitySelectedSortOrder } from './sort-tail.mts'

// Anonymous search reads the current community and owner by ID from their entity cache.
function communityProjection(projection: 'full' | 'references', sort: CommunitySortMode) {
  if (projection === 'references') {
    return {
      columns: sort === 'name' ? sql`selected.id, selected.name` : sql`selected.id`,
      joins: sql``,
    }
  }
  const columns = sql``.append(communityColumns('c'))
  columns.append(sql`, u.id AS owner_id, u.username AS owner_username,
    (SELECT e.account_type FROM view_embedded_users e WHERE e.id = u.id) AS owner_account_type`)
  columns.append(buildCommunityImagePlacementSelect())
  // A generic plan can hash every community for a parameterized page size.
  // Keep hydration to one primary-key lookup for each selected row.
  const joins = sql` JOIN LATERAL (SELECT `.append(communityColumns('hydrated'))
  joins.append(sql` FROM communities hydrated WHERE hydrated.id = selected.id LIMIT 1) c ON TRUE
    LEFT JOIN users u ON u.id = c.created_by_id`)
  return { columns, joins }
}

export function selectCommunityPage(
  projection: 'full' | 'references',
  sort: CommunitySortMode,
  ranked: boolean,
  viewerId?: string,
) {
  const { columns, joins } = communityProjection(projection, sort)
  const query = sql` SELECT `
  if (ranked) query.append(sql`selected.tier, `)
  query.append(columns)
  if (projection === 'full' && viewerId) query.append(activeBanColumn(viewerId))
  if (sort === 'trending') query.append(sql`, selected.trending_score`)
  query.append(sql`,
      COALESCE(selected.member_count, 0) AS member_count,
      vm.post_count,
      COALESCE(selected.list_item_count, 0) AS list_item_count,
      COALESCE(selected.proxy_follow_count, 0) AS proxy_follow_count,
      COALESCE(selected.proxy_mute_count, 0) AS proxy_mute_count,
      COALESCE(selected.virtual_subscription_count, 0) AS virtual_subscription_count
    FROM candidate_communities selected`)
  query.append(joins)
  query.append(sql` JOIN LATERAL (
    WITH keyed_metrics AS MATERIALIZED (
      SELECT post_count FROM view_community_metrics WHERE id = selected.id)
    SELECT post_count FROM keyed_metrics
  ) vm ON TRUE`)
  return query.append(communitySelectedSortOrder(sort, ranked))
}
