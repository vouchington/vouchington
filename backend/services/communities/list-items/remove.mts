import { invalidate } from '@services/entity-cache/invalidate'
import { write } from '@data-stores/psql'
import assert from 'http-assert'
import { getCommunityListItemStorageConfig } from './catalog.mts'
import { getCommunity } from '../get.mts'
import type { CommunityListItemType } from './types.mts'

export async function removeCommunityListItem(
  currentUserId: string,
  communityId: string,
  itemId: string,
  itemType: CommunityListItemType,
): Promise<void> {
  const community = await getCommunity(communityId)
  assert(community, 404, 'Community not found')
  assert(!community.archived_at, 409, 'Archived communities cannot be updated')

  const { table } = getCommunityListItemStorageConfig(itemType)
  const values = [currentUserId, itemId, communityId]
  const { rows } = await (() => {
    switch (table) {
      case 'community_list_topics':
        return write(
          `/* removeCommunityListItem */
          UPDATE community_list_topics
          SET removed_at = NOW(), removed_by_id = $1
          WHERE id = $2 AND community_id = $3 AND removed_at IS NULL
          RETURNING id`,
          values,
        )
      case 'community_list_posts':
        return write(
          `/* removeCommunityListItem */
          UPDATE community_list_posts
          SET removed_at = NOW(), removed_by_id = $1
          WHERE id = $2 AND community_id = $3 AND removed_at IS NULL
          RETURNING id`,
          values,
        )
      case 'community_list_url_hostnames':
        return write(
          `/* removeCommunityListItem */
          UPDATE community_list_url_hostnames
          SET removed_at = NOW(), removed_by_id = $1
          WHERE id = $2 AND community_id = $3 AND removed_at IS NULL
          RETURNING id`,
          values,
        )
      case 'community_list_urls':
        return write(
          `/* removeCommunityListItem */
          UPDATE community_list_urls
          SET removed_at = NOW(), removed_by_id = $1
          WHERE id = $2 AND community_id = $3 AND removed_at IS NULL
          RETURNING id`,
          values,
        )
      case 'community_list_rss_feeds':
        return write(
          `/* removeCommunityListItem */
          UPDATE community_list_rss_feeds
          SET removed_at = NOW(), removed_by_id = $1
          WHERE id = $2 AND community_id = $3 AND removed_at IS NULL
          RETURNING id`,
          values,
        )
    }
  })()

  assert(rows.length > 0, 404, 'List item not found')
  await invalidate.communities(community.id, community.slug)
}
