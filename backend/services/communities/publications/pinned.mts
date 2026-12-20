import { createSearchCache } from '@services/entity-cache/search-cache'
import createHttpError from 'http-errors'
import { read, beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import type { PrivateUser, BasicUser } from '@services/users/types'
import type { CommunityPinnedPost } from '../types.mts'
import { assertModeratorAccess } from './moderate.mts'
import {
  buildPrivacyFilter,
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from '@modules/feed-query-builders'
import { recordModeratorActions } from '@services/moderator-actions'

export async function getPinnedPosts(
  communityId: string,
  currentUser?: BasicUser | null,
): Promise<CommunityPinnedPost[]> {
  const query = sql`/* getPinnedPosts */
    SELECT cpp.community_id, cpp.post_id, cpp.order_index, cpp.pinned_by_id, cpp.created_at
    FROM community_pinned_posts cpp
    JOIN community_post_reviews pub
      ON pub.community_id = cpp.community_id
      AND pub.post_id = cpp.post_id
      AND pub.approved_at IS NOT NULL
      AND pub.unpublished_at IS NULL
      AND pub.rejected_at IS NULL
    JOIN view_posts vp ON vp.id = cpp.post_id
    JOIN posts root_post ON root_post.id = COALESCE(vp.root_post_id, vp.id)
    WHERE cpp.community_id = ${communityId}
      AND vp.community_id = ${communityId}
      AND vp.deleted_at IS NULL
      AND vp.post_type != 'topic_recommendation'
  `

  const eligibility = currentUser
    ? buildViewerPostDiscoveryEligibilityFilter('vp', 'root_post', {
        currentUserId: currentUser.id,
        includeArchivedCommunities: true,
        isAdministrator: currentUser.roles.includes('administrator'),
      })
    : buildPublicPostEligibilityFilter('vp', 'root_post', { includeArchivedCommunities: true })
  query.append(sql` AND `).append(eligibility)

  query.append(sql` ORDER BY cpp.order_index ASC LIMIT 3`)

  const { rows } = await read(query)
  return rows as CommunityPinnedPost[]
}

export async function getPinnedPostIds(
  communityId: string,
  currentUser?: BasicUser | null,
): Promise<string[]> {
  const pins = await getPinnedPosts(communityId, currentUser)
  return pins.map(p => p.post_id)
}

export const getPinnedPostIdsCached = createSearchCache(
  'community_pinned_post_ids_anon',
  ({ communityId }: { communityId: string }) => getPinnedPostIds(communityId),
)

export async function setPinnedPosts(
  currentUser: PrivateUser,
  communityId: string,
  postIds: string[],
): Promise<CommunityPinnedPost[]> {
  assert(Array.isArray(postIds), 422, 'post_ids must be an array')
  assert(postIds.length <= 3, 422, 'Cannot pin more than 3 posts')
  assert(new Set(postIds).size === postIds.length, 422, 'Duplicate post IDs are not allowed')
  for (const postId of postIds) {
    assert(isUUID(postId), 422, `Invalid post ID: ${postId}`)
  }

  await assertModeratorAccess(currentUser, communityId)

  if (postIds.length > 0) {
    // Verify all posts are approved in this community and visible to the moderator
    const query = sql`/* setPinnedPosts:validate */
      SELECT cpp.post_id
      FROM community_post_reviews cpp
      JOIN view_posts vp ON vp.id = cpp.post_id
      WHERE cpp.community_id = ${communityId}
        AND cpp.post_id = ANY(${postIds}::uuid[])
        AND vp.community_id = ${communityId}
        AND vp.deleted_at IS NULL
        AND cpp.approved_at IS NOT NULL
        AND cpp.unpublished_at IS NULL
        AND cpp.rejected_at IS NULL
    `

    const privacyFilter = buildPrivacyFilter('vp', currentUser)
    if (privacyFilter) {
      query.append(sql` AND `).append(privacyFilter)
    }

    const { rows } = await read(query)
    const validIds = new Set((rows as { post_id: string }[]).map(r => r.post_id))
    for (const postId of postIds) {
      assert(validIds.has(postId), 422, `Post ${postId} is not an approved post in this community`)
    }
  }

  await using query = await beginTransaction()

  // Wait for overlapping replacements before the DELETE takes its statement snapshot.
  // lock-reason: prevents: a position conflict when DELETE misses newly replaced pins; writer: concurrent setPinnedPosts.
  await query(sql`/* setPinnedPosts:lockOldPins */
      SELECT post_id FROM community_pinned_posts
      WHERE community_id = ${communityId}
      ORDER BY post_id
      FOR UPDATE
    `)
  const { rows: prevPinRows } = await query<{ post_id: string }>(sql`/* setPinnedPosts:delete */
      DELETE FROM community_pinned_posts
      WHERE community_id = ${communityId}
      RETURNING post_id
    `)
  const prevPins = prevPinRows.map(r => r.post_id)

  let pins: CommunityPinnedPost[] = []
  if (postIds.length > 0) {
    try {
      const { rows } = await query(sql`/* setPinnedPosts:insert */
      INSERT INTO community_pinned_posts (community_id, post_id, order_index, pinned_by_id)
      SELECT ${communityId}, post_id, order_index, ${currentUser.id}
      FROM UNNEST(${postIds}::uuid[], ${postIds.map((_, i) => i)}::smallint[]) AS t(post_id, order_index)
      RETURNING community_id, post_id, order_index, pinned_by_id, created_at
    `)
      pins = rows as CommunityPinnedPost[]
    } catch (err) {
      // Empty lists have no old pins to wait on. Another replacement can claim
      // either the same post or the same position before this INSERT.
      if (
        err instanceof Error &&
        'code' in err &&
        err.code === '23505' &&
        'constraint' in err &&
        (err.constraint === 'community_pinned_posts_pkey' ||
          err.constraint === 'idx_community_pinned_posts__order')
      ) {
        throw createHttpError(409, 'Pinned posts changed. Reload and try again.')
      }
      throw err
    }
  }
  await query.commit()

  // Log pin/unpin per changed post
  const oldSet = new Set(prevPins)
  const newSet = new Set(postIds)
  const pinned = postIds.filter(id => !oldSet.has(id))
  const unpinned = prevPins.filter((id: string) => !newSet.has(id))

  await recordModeratorActions(currentUser.id, [
    ...pinned.map(postId => ({ actionType: 'pin' as const, communityId, postId })),
    ...unpinned.map(postId => ({ actionType: 'unpin' as const, communityId, postId })),
  ])

  return pins
}
