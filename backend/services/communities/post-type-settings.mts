import { invalidate } from '@services/entity-cache/invalidate'
import sql from 'sql-template-strings'
import { write } from '@data-stores/psql'
import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import type { Community, CommunityMember } from './types.mts'
import { getCommunity, type CommunityWithOwner } from './get.mts'
import { currentUserCanModerateCommunity } from './authorization.mts'
import { communityUpdateReturning } from './community-update-returning.mts'
import { mapCommunityWithOwner, type CommunityRowWithOwner } from './get-mapping.mts'

export type CommunityRootPostType = 'discussion' | 'review' | 'experience'

export type UpdateCommunityPostTypeSettingsInput = {
  should_allow_review_posts?: boolean
  should_allow_experience_posts?: boolean
}

export function isCommunityRootPostType(postType: string): postType is CommunityRootPostType {
  return postType === 'discussion' || postType === 'review' || postType === 'experience'
}

export function communityAllowsPostType(
  community: Pick<Community, 'should_allow_review_posts' | 'should_allow_experience_posts'>,
  postType: CommunityRootPostType,
): boolean {
  if (postType === 'discussion') return true
  if (postType === 'review') return community.should_allow_review_posts
  return community.should_allow_experience_posts
}

export async function updateCommunityPostTypeSettings(
  currentUser: PrivateUser,
  communityId: string,
  input: UpdateCommunityPostTypeSettingsInput,
  membership?: CommunityMember | null,
  loadedCommunity?: CommunityWithOwner,
): Promise<CommunityWithOwner> {
  const community = loadedCommunity ?? (await getCommunity(communityId))
  assert(community, 404, 'Community not found')
  assert(!community.archived_at, 403, 'Cannot update archived community')
  assert(currentUserCanModerateCommunity(currentUser, community, membership), 403, 'Forbidden')

  if ('should_allow_review_posts' in input) {
    assert(
      typeof input.should_allow_review_posts === 'boolean',
      422,
      'should_allow_review_posts must be boolean',
    )
  }
  if ('should_allow_experience_posts' in input) {
    assert(
      typeof input.should_allow_experience_posts === 'boolean',
      422,
      'should_allow_experience_posts must be boolean',
    )
  }

  const updateQuery = sql`UPDATE communities SET `
  const updates: ReturnType<typeof sql>[] = []

  if ('should_allow_review_posts' in input) {
    updates.push(sql`should_allow_review_posts = ${input.should_allow_review_posts}`)
  }
  if ('should_allow_experience_posts' in input) {
    updates.push(sql`should_allow_experience_posts = ${input.should_allow_experience_posts}`)
  }

  if (updates.length === 0) updates.push(sql`name = name`)
  for (const [index, update] of updates.entries()) {
    if (index > 0) updateQuery.append(sql`, `)
    updateQuery.append(update)
  }
  updateQuery.append(sql`
    WHERE id = ${communityId}
      AND deleted_at IS NULL AND archived_at IS NULL`)

  const statement = sql`/* updateCommunityPostTypeSettings */`.append(
    communityUpdateReturning(sql``, updateQuery),
  )
  const { rows } = await write<CommunityRowWithOwner>(statement)
  const updated = rows[0] ? mapCommunityWithOwner(rows[0]) : null
  if (updated) await invalidate.communities(updated.id, updated.slug)
  if (!updated) {
    assert(await getCommunity(communityId, { readOnly: false }), 404, 'Community not found')
    assert(false, 403, 'Cannot update archived community')
  }
  return updated
}
