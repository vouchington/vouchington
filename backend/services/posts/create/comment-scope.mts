import type { TransactionQuery } from '@data-stores/psql/types'
import type { PrivateUser } from '@services/users/types'
import type { CreatePostInput, Post } from '../types.mts'
import type { PostScope } from './community-scope-types.mts'
import { isUUID } from '@modules/utils'
import { createCodedError } from '@vouchington/sentry'
import { POST_THREAD_LOCKED, USER_REPLY_BLOCKED } from '@modules/on-error/error-codes'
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
  options: { query: TransactionQuery }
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
  const known = parentPost?.id === updates.parent_post_id ? parentPost : undefined
  assert(!known?.deleted_at, 422, 'Cannot reply to a deleted post or comment')
  const parent = await readReplyScope(options.query, updates.parent_post_id, creator.id, known)
  assert(parent, 422, 'Parent post not found')
  if (parent.locked) {
    throw createCodedError(403, 'This thread is locked', POST_THREAD_LOCKED)
  }
  if (parent.blocked) {
    throw createCodedError(403, 'You cannot reply to this person.', USER_REPLY_BLOCKED)
  }
  const communityId = parent.community_id ?? null
  if (communityId) {
    await assertCanCommentOnCommunityPost(creator, parent, communityId, options, updates)
  }
  return {
    communityId,
    parentId: parent.id,
    rootId: parent.root_post_id ?? parent.id,
  }
}

type ReplyScope = {
  id: string
  post_type: string
  root_post_id: string | null
  community_id: string | null
  locked: boolean
  blocked: boolean
}

async function readReplyScope(
  query: TransactionQuery,
  parentId: string,
  creatorId: string,
  known?: Post,
) {
  // Delegated authorization has already loaded the parent in this transaction.
  if (
    known &&
    (known.locked_at || (!known.root_post_id && (known.is_anonymous || !known.created_by_id)))
  ) {
    return {
      id: known.id,
      post_type: known.post_type,
      community_id: known.community_id ?? null,
      root_post_id: known.root_post_id,
      locked: Boolean(known.locked_at),
      blocked: false,
    }
  }
  const parent = known
    ? sql`SELECT ${known.id}::uuid AS id, ${known.post_type}::post_types AS post_type,
          ${known.root_post_id}::uuid AS root_post_id, ${known.community_id}::uuid AS community_id,
          ${known.created_by_id}::uuid AS created_by_id, ${known.is_anonymous}::boolean AS is_anonymous,
          false AS locked`
    : sql`SELECT p.id, p.post_type, p.root_post_id, p.community_id, p.created_by_id, p.is_anonymous,
          EXISTS (SELECT 1 FROM post_locks pl WHERE pl.post_id = p.id AND pl.lifted_at IS NULL) AS locked
        FROM posts p WHERE p.id = ${parentId} AND p.deleted_at IS NULL`
  const statement = sql`/* resolveCommentScope */
    SELECT parent.id, parent.post_type, parent.root_post_id, parent.community_id,
      parent.locked OR EXISTS (
        SELECT 1 FROM posts root
        JOIN post_locks rl ON rl.post_id = root.id AND rl.lifted_at IS NULL
        WHERE root.id = parent.root_post_id AND root.deleted_at IS NULL
      ) AS locked,
      -- Refusing a reply to an anonymous parent would identify its author.
      NOT parent.is_anonymous AND EXISTS (
        SELECT 1 FROM relation__user__block__user b
        WHERE b.subject_id = parent.created_by_id AND b.object_id = ${creatorId}
          AND b.deleted_at IS NULL
      ) AS blocked
    FROM (`
    .append(parent)
    .append(') parent')
  const { rows } = await query<ReplyScope>(statement)
  return rows[0]
}

async function assertCanCommentOnCommunityPost(
  creator: PrivateUser,
  parent: { id: string; post_type: string; root_post_id: string | null },
  communityId: string,
  { query }: { query: TransactionQuery },
  updates: CreatePostInput,
): Promise<void> {
  const options = { query }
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
