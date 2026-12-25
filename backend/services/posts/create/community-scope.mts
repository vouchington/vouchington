import type { QueryOptions, TransactionQuery } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import type { CreatePostInput, Post } from '../types.mts'
import type { CreatePostDefaults } from './validation.mts'
import { isUUID } from '@modules/utils'
import { createCodedError } from '@vouchington/sentry'
import { POST_THREAD_LOCKED } from '@modules/on-error/error-codes'
import { getPostByAny } from '../get.mts'
import { loadCommunityWithViewer } from '@services/communities/load-with-viewer'
import { currentUserCanPostInCommunity } from '@services/communities/authorization'
import { communityBannedError } from '@services/communities/bans/get'
import { getCommunityPostRestrictionDecision } from '@services/communities/restrictions/enforce'
import assert from 'http-assert'
import { resolveCommentScope } from './comment-scope.mts'
import type { PostScope } from './community-scope-types.mts'
export type { PostScope } from './community-scope-types.mts'

export async function resolvePostScope({
  creator,
  defaults,
  options,
  updates,
  parentPost,
}: {
  creator: PrivateUser
  defaults: CreatePostDefaults
  options: { query: TransactionQuery }
  updates: CreatePostInput
  /** Parent already checked by delegated parent/root authorization. */
  parentPost?: Post
}): Promise<PostScope> {
  if (defaults.postType === 'comment') {
    return resolveCommentScope({ creator, options, updates, parentPost })
  }
  if (updates.community_id !== undefined) {
    return resolveCommunityPostScope({
      creator,
      defaults,
      options,
      updates,
    })
  }
  assert(
    !updates.parent_post_id,
    422,
    'parent_post_id is only allowed for comments or community discussions',
  )
  return { communityId: null, parentId: null, rootId: null }
}

async function resolveCommunityPostScope({
  creator,
  defaults,
  options,
  updates,
}: {
  creator: PrivateUser
  defaults: CreatePostDefaults
  options: QueryOptions
  updates: CreatePostInput
}): Promise<PostScope> {
  assert(isUUID(updates.community_id!), 422, 'Invalid community_id')
  assert(
    (defaults.broadcast === 'everyone' && defaults.privacy === 'public') ||
      (defaults.broadcast === 'users' && defaults.privacy === 'private'),
    422,
    'Community posts must be public for everyone or private for signed-in users',
  )
  const { community, membership, hasActiveBan } = await loadCommunityWithViewer(
    updates.community_id!,
    creator.id,
    options,
    { includeActiveBan: true },
  )
  assert(!community.archived_at, 403, 'Community is archived')
  if (hasActiveBan) throw communityBannedError()
  assert(
    currentUserCanPostInCommunity(creator, community, membership),
    403,
    'You cannot post in this community',
  )
  const { requiresPostApproval } = await getCommunityPostRestrictionDecision({
    communityId: community.id,
    currentUser: creator,
    membership,
    updates,
    options,
  })
  assert(
    community.visibility === 'public' ||
      (defaults.broadcast === 'users' && defaults.privacy === 'private'),
    422,
    'Private community posts must be private for signed-in users',
  )
  const communityReviewApprovalRequired = Boolean(
    community.post_approval_required_at || requiresPostApproval,
  )
  if (!updates.parent_post_id) {
    return {
      communityId: community.id,
      parentId: null,
      rootId: null,
      communityReviewApprovalRequired,
    }
  }
  return {
    ...(await resolveDiscussInCommunityScope({ communityId: community.id, options, updates })),
    communityReviewApprovalRequired,
  }
}

async function resolveDiscussInCommunityScope({
  communityId,
  options,
  updates,
}: {
  communityId: string
  options: QueryOptions
  updates: CreatePostInput
}): Promise<PostScope> {
  assert(
    updates.post_type === 'discussion',
    422,
    'Only discussions can be discussed in a community',
  )
  assert(isUUID(updates.parent_post_id!), 422, 'Invalid parent_post_id')
  const sourcePost = await getPostByAny(updates.parent_post_id!, options)
  assert(sourcePost, 422, 'Source post not found')
  assert(!sourcePost.deleted_at, 422, 'Source post not found')
  assert(!sourcePost.community_id, 422, 'Only global posts can be discussed in a community')
  assert(sourcePost.post_type !== 'comment', 422, 'Comments cannot be discussed in a community')
  assert(!sourcePost.root_post_id, 422, 'Only root posts can be discussed in a community')
  assert(
    sourcePost.broadcast === 'everyone' && sourcePost.privacy === 'public',
    422,
    'Only globally visible public posts can be discussed in a community',
  )
  assert(
    sourcePost.clearance_status === 'approved',
    422,
    'Only approved posts can be discussed in a community',
  )
  if (sourcePost.locked_at) {
    throw createCodedError(403, 'This thread is locked', POST_THREAD_LOCKED)
  }
  return { communityId, parentId: sourcePost.id, rootId: null }
}
