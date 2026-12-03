import type { QueryExecutor, QueryOptions } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import type { CreatePostInput, Post } from '../types.mts'
import type { PostScope } from './community-scope-types.mts'
import { isUUID } from '@modules/utils'
import { createCodedError } from '@vouchington/sentry'
import { POST_THREAD_LOCKED } from '@modules/on-error/error-codes'
import { getPostByAny } from '../get.mts'
import { getCommunityMember } from '@services/communities/members/get'
import { assertNotBanned } from '@services/communities/bans/get'
import { getCommunityPostRestrictionDecision } from '@services/communities/restrictions/enforce'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export async function resolveCommentScope({
  creator,
  options,
  updates,
  parentPost,
}: {
  creator: PrivateUser
  options: QueryOptions
  updates: CreatePostInput
  parentPost?: Post
}): Promise<PostScope> {
  assert(updates.parent_post_id, 422, 'parent_post_id is required for comments')
  assert(isUUID(updates.parent_post_id), 422, 'Invalid parent_post_id')
  assert(
    updates.community_id === undefined,
    422,
    'Comments inherit community scope from their parent',
  )
  const parent =
    parentPost?.id === updates.parent_post_id
      ? parentPost
      : await getPostByAny(updates.parent_post_id, options)
  assert(parent, 422, 'Parent post not found')
  assert(!parent.deleted_at, 422, 'Cannot reply to a deleted post or comment')
  if (parent.locked_at) {
    throw createCodedError(403, 'This thread is locked', POST_THREAD_LOCKED)
  }
  if (parent.root_post_id) {
    const root = await getPostByAny(parent.root_post_id, options)
    if (root?.locked_at) {
      throw createCodedError(403, 'This thread is locked', POST_THREAD_LOCKED)
    }
  }
  const communityId = parent.community_id ?? null
  if (communityId) {
    await assertCanCommentOnCommunityPost(
      creator,
      parent,
      communityId,
      options,
      updates,
      options.query!,
    )
  }
  return {
    communityId,
    parentId: parent.id,
    rootId: parent.root_post_id ?? parent.id,
  }
}

async function assertCanCommentOnCommunityPost(
  creator: PrivateUser,
  parent: { id: string; post_type: string; root_post_id: string | null },
  communityId: string,
  options: QueryOptions,
  updates: CreatePostInput,
  query: QueryExecutor,
): Promise<void> {
  await assertNotBanned(communityId, creator.id, options)
  const membership = await getCommunityMember(communityId, creator.id, options)
  assert(membership, 403, 'You must be a member of this community to comment in it')
  await getCommunityPostRestrictionDecision({
    communityId,
    currentUser: creator,
    membership,
    updates,
    options,
  })
  const reviewPostId = parent.post_type === 'comment' ? parent.root_post_id : parent.id
  assert(reviewPostId, 422, 'Parent community post not found')
  const { rows } = await query(sql`/* createPost:comment-community-review */
    SELECT approved_at, rejected_at, unpublished_at
    FROM community_post_reviews
    WHERE community_id = ${communityId}
      AND post_id = ${reviewPostId}
    LIMIT 1
  `)
  const review = rows[0]
  assert(
    review?.approved_at && !review.rejected_at && !review.unpublished_at,
    403,
    'Cannot comment on an unapproved community post',
  )
}
