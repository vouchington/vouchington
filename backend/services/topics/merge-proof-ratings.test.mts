import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestPost,
  createTestTopic,
  createTestUser,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { commitTestPostgresHolderAfterActionOrWait } from '@voucha/test-helpers/postgres-lock-skip'
import { processTopicMergePostTopicProofPage } from './merge-post-topic-proof-page.mts'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { captureAddedPublicationEffectsForScopes } from '@voucha/test-helpers/publication-effect-jobs'
import {
  getTopicMergeProofRatings,
  lockTopicMergeProofPostForTest,
  hardDeleteTopicMergeProofPostForTest,
  seedTopicMergeProofRatings,
} from '@voucha/test-helpers/topic-merge-proof-ratings'

const contentBase64 = Buffer.from('%PDF-1.7\nProof evidence\n%%EOF').toString('base64')

describe('topic merge proof verification', () => {
  it.each([false, true])(
    'invalidates evidence when a source rating is moved or collides: %s',
    async collision => {
      const [author, admin] = await Promise.all([
        createTestUser(),
        createTestUser({ administrator: true }),
      ])
      const [source, destination, unrelatedTopic] = await Promise.all([
        createTestTopic({ user: admin }),
        createTestTopic({ user: admin }),
        createTestTopic({ user: admin }),
      ])
      const [review, unrelated] = await Promise.all([
        createTestPost({ user: author, post_type: 'review' }),
        createTestPost({ user: author, post_type: 'review' }),
      ])
      await Promise.all([
        seedTopicMergeProofRatings(review.id, source.id, destination.id, collision),
        seedTopicMergeProofRatings(unrelated.id, unrelatedTopic.id, destination.id, false),
      ])
      const authorRequest = createRequest()
      const adminRequest = createRequest()
      await Promise.all([authorRequest.authenticateAs(author), adminRequest.authenticateAs(admin)])
      const path = `/api/v1/posts/${review.id}/proof`
      const unrelatedPath = `/api/v1/posts/${unrelated.id}/proof`
      for (const proofPath of [path, unrelatedPath]) {
        await authorRequest.post(proofPath).send({ contentBase64 }).expect(204)
        const downloaded = await adminRequest.get(`${proofPath}/file`).expect(200)
        await adminRequest
          .post(`${proofPath}/verify`)
          .send({ proofId: downloaded.headers['x-proof-id'] })
          .expect(204)
      }
      const oldToken = (await adminRequest.get(`${path}/file`).expect(200)).headers['x-proof-id']
      const jobs = await captureAddedPublicationEffectsForScopes([review.id, unrelated.id], () =>
        mergeTopicIdsForTest(admin, source.id, destination.id),
      )
      expect(await getTopicMergeProofRatings(review.id)).toEqual([
        { topic_id: destination.id, rating: collision ? 5 : 2 },
      ])
      await adminRequest
        .get(path)
        .expect(200)
        .expect(({ body }) => expect(body.proofVerified).toBe(false))
      await adminRequest
        .get(unrelatedPath)
        .expect(200)
        .expect(({ body }) => expect(body.proofVerified).toBe(true))
      await adminRequest.post(`${path}/verify`).send({ proofId: oldToken }).expect(409)
      expect(
        jobs.filter(job => job.reason === 'post_ratings_changed').map(job => job.scope.id),
      ).toEqual([review.id])
    },
  )
  it('leaves the rating unchanged on post-lock timeout and succeeds when retried', async () => {
    const admin = await createTestUser({ administrator: true })
    const [source, destination] = await Promise.all([
      createTestTopic({ user: admin }),
      createTestTopic({ user: admin }),
    ])
    const review = await createTestPost({ user: admin, post_type: 'review' })
    await seedTopicMergeProofRatings(review.id, source.id, destination.id, false)
    await withPostgresTransactionForTest(async held => {
      await lockTopicMergeProofPostForTest(held, review.id)
      await using query = await beginTransaction()
      await expect(
        processTopicMergePostTopicProofPage(
          query,
          'post_review_topic_ratings',
          source.id,
          destination.id,
          1,
        ),
      ).rejects.toMatchObject({ code: '55P03' })
    })
    expect(await getTopicMergeProofRatings(review.id)).toEqual([{ topic_id: source.id, rating: 2 }])
    await using query = await beginTransaction()
    await expect(
      processTopicMergePostTopicProofPage(
        query,
        'post_review_topic_ratings',
        source.id,
        destination.id,
        1,
      ),
    ).resolves.toBe(1)
    await query.commit()
    expect(await getTopicMergeProofRatings(review.id)).toEqual([
      { topic_id: destination.id, rating: 2 },
    ])
  })
  it('keeps scanning when the selected post is hard-deleted before its lock is acquired', async () => {
    const admin = await createTestUser({ administrator: true })
    const [source, destination] = await Promise.all([
      createTestTopic({ user: admin }),
      createTestTopic({ user: admin }),
    ])
    const reviews = await Promise.all([
      createTestPost({ user: admin, post_type: 'review' }),
      createTestPost({ user: admin, post_type: 'review' }),
    ])
    reviews.sort((a, b) => a.id.localeCompare(b.id))
    await Promise.all(
      reviews.map(review =>
        seedTopicMergeProofRatings(review.id, source.id, destination.id, false),
      ),
    )
    await using holder = await beginTransaction()
    await hardDeleteTopicMergeProofPostForTest(holder, reviews[0]!.id)
    const first = await commitTestPostgresHolderAfterActionOrWait(
      holder,
      'topicMergePostTopicProofPage:lockPosts',
      async () => {
        await using query = await beginTransaction()
        const processed = await processTopicMergePostTopicProofPage(
          query,
          'post_review_topic_ratings',
          source.id,
          destination.id,
          1,
        )
        await query.commit()
        return processed
      },
    )
    expect(first).toBe(1)
    expect(await getTopicMergeProofRatings(reviews[1]!.id)).toEqual([
      { topic_id: source.id, rating: 2 },
    ])
    await using query = await beginTransaction()
    expect(
      await processTopicMergePostTopicProofPage(
        query,
        'post_review_topic_ratings',
        source.id,
        destination.id,
        1,
      ),
    ).toBe(1)
    await query.commit()
    expect(await getTopicMergeProofRatings(reviews[1]!.id)).toEqual([
      { topic_id: destination.id, rating: 2 },
    ])
  })
})
