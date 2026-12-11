import { describe, expect, it } from 'vitest'
import {
  createTestTopic,
  createTestUser,
  createTestUserWithAge,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { withConcurrentProofUploadForTest } from '@voucha/test-helpers/post-proof-rating-race'
import { createPost } from '../create.mts'
import { getPostByAny } from '../get.mts'
import { addPostRating } from '../post-ratings.mts'
import { replacePostRatings } from '../post-ratings/replace.mts'
import { getPostProofState } from '../proof-access.mts'

describe('proof upload racing review rating edits', () => {
  it.each(['add', 'replace'] as const)(
    'rejects a stale serializable %s and invalidates the uploaded proof on retry',
    async method => {
      const author = await createTestUserWithAge(400 * 86_400_000)
      const admin = await createTestUser({ administrator: true })
      const [initial, added] = await Promise.all([
        createTestTopic({ user: author }),
        createTestTopic({ user: author }),
      ])
      const post = await createPost(author, WEB_PROVENANCE, {
        post_type: 'review',
        markdown:
          'This review provides detailed observations about the product, including its strengths and weaknesses. It describes the experience and gives readers useful context about the tradeoffs. The practical results improved with continued use over time.',
        review_topic_ratings: [{ topic_id: initial.id, rating: 3 }],
      })
      const original = [{ topic_id: initial.id, rating: 3, order_index: 0 }]
      const addition = { topic_id: added.id, rating: 4, order_index: 1 }
      const edit = () =>
        method === 'add'
          ? addPostRating(author, post, addition)
          : replacePostRatings(author, post, [...original, addition], original)

      await expect(withConcurrentProofUploadForTest(author, post.id, edit)).rejects.toMatchObject({
        status: 409,
        code: 'POST_WRITE_SERIALIZATION_CONFLICT',
      })
      const uploaded = await getPostProofState(admin, post.id)
      expect(uploaded.hasProof).toBe(true)
      expect(uploaded.proofId).toBeTruthy()
      const unchanged = await getPostByAny(post.id, { readOnly: false })
      expect(unchanged?.review_topic_ratings?.map(rating => rating.topic_id)).toEqual([initial.id])

      await edit()
      const afterRetry = await getPostProofState(admin, post.id)
      expect(afterRetry.proofId).not.toBe(uploaded.proofId)
      const saved = await getPostByAny(post.id, { readOnly: false })
      expect(saved?.review_topic_ratings?.map(rating => rating.topic_id)).toEqual([
        initial.id,
        added.id,
      ])
    },
  )
})
