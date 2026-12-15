import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { invalidate } from '../../services/entity-cache/invalidate.mts'
import type { CommunityVisibility } from '@voucha/types/entities/community'

export async function archiveTestCommunity(options: {
  communityId: string
  archivedById: string
}): Promise<void> {
  await write(
    sql`/* archiveTestCommunity */
    UPDATE communities
    SET archived_at = CURRENT_TIMESTAMP,
        archived_by_id = ${options.archivedById}
    WHERE id = ${options.communityId}`,
  )
  await invalidate.communitiesById(options.communityId)
}

export async function unarchiveTestCommunity(communityId: string): Promise<void> {
  await write(sql`/* unarchiveTestCommunity */
    UPDATE communities SET archived_at = NULL, archived_by_id = NULL
    WHERE id = ${communityId}`)
  await invalidate.communitiesById(communityId)
}

/** Changes visibility without loading the community through a product reader. */
export async function setTestCommunityVisibility(options: {
  communityId: string
  visibility: CommunityVisibility
}): Promise<void> {
  await write(sql`/* setTestCommunityVisibility */
    UPDATE communities
    SET visibility = ${options.visibility}
    WHERE id = ${options.communityId}::uuid
  `)
  await invalidate.communitiesById(options.communityId)
}

/** Marks a community deleted without clearing posts.community_id. */
export async function deleteTestCommunity(options: {
  communityId: string
  deletedById: string
}): Promise<void> {
  await write(sql`/* deleteTestCommunity */
    UPDATE communities
    SET deleted_at = CURRENT_TIMESTAMP,
        deleted_by_id = ${options.deletedById}
    WHERE id = ${options.communityId}::uuid
  `)
  await invalidate.communitiesById(options.communityId)
}
