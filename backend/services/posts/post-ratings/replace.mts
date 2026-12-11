import type { PrivateUser } from '@services/users/types'
import type { Post } from '../types.mts'
import { write } from '@data-stores/psql'
import { runWithTransaction } from '@data-stores/psql/run-with-transaction'
import { currentUserCanUpdatePost } from '../authorization.mts'
import {
  assertReviewTopicsAllowReviews,
  assertValidReviewTopicRatings,
} from '../validate-review-topic-ratings.mts'
import { createPostRevision } from '@services/post-revisions'
import { recordPostPublicationChange } from '@services/post-publication'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { postTypeCooldownApplies } from '@services/user-rate-limits/config'
import { assertPostingCooldown } from '../create/posting-cooldown.mts'
import { throwPostWriteSerializationConflict } from '@modules/utils/serialization-conflict'
import { settlePostRatingEffects } from '../post-ratings.mts'
import { lockDelegatedPostThread } from '../delegated-write-locks.mts'
import { invalidatePostProofVerification } from '../invalidate-proof-verification.mts'
import assert from 'http-assert'
import sql from 'sql-template-strings'

type NewPostRating = { topic_id: string; rating: number; order_index: number }

export async function replacePostRatings(
  user: PrivateUser,
  post: Post,
  ratings: NewPostRating[],
  expectedRatings: NewPostRating[],
  membershipPlan: ContributionLimitMembershipPlan = null,
) {
  assert(currentUserCanUpdatePost(user, post), 403, 'Forbidden')
  assert(post.post_type === 'review', 422, 'Post is not a review')
  for (const rating of ratings) {
    assert(
      Number.isInteger(rating.order_index) &&
        rating.order_index >= 0 &&
        rating.order_index <= 2_147_483_647,
      422,
      'Invalid order_index',
    )
  }
  const checkCooldown = postTypeCooldownApplies('review')
  const impactedTopicIds = await runWithTransaction(
    undefined,
    async query => {
      await lockDelegatedPostThread(post.id, { query })
      const { rows: existing } = await query<
        NewPostRating & { visible: boolean }
      >(sql`/* replacePostRatings.read */
      SELECT prtr.topic_id, prtr.rating, prtr.order_index, review_topics.id IS NOT NULL AS visible
      FROM post_review_topic_ratings prtr
      LEFT JOIN view_embedded_topics review_topics ON review_topics.id = prtr.topic_id
      WHERE prtr.post_id = ${post.id}
    `)
      const visible = existing.filter(rating => rating.visible)
      const hidden = existing.filter(rating => !rating.visible)
      const expectedByTopic = new Map(expectedRatings.map(rating => [rating.topic_id, rating]))
      assert(
        expectedByTopic.size === expectedRatings.length &&
          visible.length === expectedRatings.length &&
          visible.every(rating => {
            const expected = expectedByTopic.get(rating.topic_id)
            return expected?.rating === rating.rating && expected.order_index === rating.order_index
          }),
        409,
        'Ratings changed since you opened this review. Refresh and try again',
      )
      const previousIds = new Set(existing.map(row => row.topic_id))
      const topicIds = ratings.map(rating => rating.topic_id)
      assertValidReviewTopicRatings([...hidden, ...ratings])
      const visibleIds = visible.map(rating => rating.topic_id)
      const addedIds = topicIds.filter(id => !previousIds.has(id))
      // ast-grep-ignore: no-three-sequential-awaits -- Validate additions before replacing rows, then upsert after deleting removed rows in the same transaction.
      await assertReviewTopicsAllowReviews(addedIds, { query })
      await write(
        sql`/* replacePostRatings.delete */
      DELETE FROM post_review_topic_ratings
      WHERE post_id = ${post.id} AND topic_id = ANY(${visibleIds}::uuid[])
        AND NOT (topic_id = ANY(${topicIds}::uuid[]))
    `,
        { query },
      )
      await write(
        sql`/* replacePostRatings.upsert */
      INSERT INTO post_review_topic_ratings (post_id, topic_id, rating, order_index)
      SELECT ${post.id}, topic_id, rating, order_index
      FROM unnest(${topicIds}::uuid[], ${ratings.map(r => r.rating)}::int[], ${ratings.map(r => r.order_index)}::int[])
        AS incoming(topic_id, rating, order_index)
      ORDER BY topic_id ASC NULLS LAST
      ON CONFLICT (post_id, topic_id) DO UPDATE
      SET rating = EXCLUDED.rating, order_index = EXCLUDED.order_index
    `,
        { query },
      )
      if (checkCooldown && post.created_by_id && addedIds.length) {
        await assertPostingCooldown(user, membershipPlan, {
          authorId: post.created_by_id,
          postId: post.id,
          postType: 'review',
          addedRatingTopicIds: addedIds,
          query,
          rootId: null,
        })
      }
      const impacted = [...new Set([...previousIds, ...topicIds])]
      if (
        visible.length !== ratings.length ||
        ratings.some(rating => expectedByTopic.get(rating.topic_id)?.rating !== rating.rating)
      ) {
        await invalidatePostProofVerification(post.id, { query })
      }
      await createPostRevision(
        post.id,
        'update',
        {
          review_topic_ratings: {
            before: [...previousIds],
            after: [...hidden.map(r => r.topic_id), ...topicIds],
          },
        },
        user.id,
        { query },
      )
      await recordPostPublicationChange(query, {
        scope: { type: 'post', postId: post.id },
        reason: 'post_ratings_changed',
        impactedTopicIds: impacted,
      })
      return impacted
    },
    { serializable: true },
  ).catch(throwPostWriteSerializationConflict)
  await settlePostRatingEffects(post.id, impactedTopicIds)
}
