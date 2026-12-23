import { randomUUID } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { createTestTopic, createTestUser, followUser, insertTestReview } from '@voucha/test-helpers'
import { getPostIds } from '../get-ids.mts'

describe('following_new and anonymous posts', () => {
  it('ranks a followed author’s anonymous post with everyone else', async () => {
    const [viewer, followed, other] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    await followUser(viewer!, followed!)
    const topic = await createTestTopic()
    const now = Date.now()
    const review = (userId: string, ageMs: number, isAnonymous = false) =>
      insertTestReview({
        userId,
        topicRatings: [{ topicId: topic.id, rating: 5 }],
        title: `Anonymous phase ${randomUUID()}`,
        markdown: 'anonymous phase review',
        createdAt: new Date(now - ageMs),
        isAnonymous,
      })
    const anonymousId = await review(followed!.id, 3_000, true)
    const otherId = await review(other!.id, 2_000)
    const namedId = await review(followed!.id, 4_000)

    const { results } = await getPostIds(viewer!, {
      universal_topic_ids: [topic.id],
      sort: 'following_new',
      limit: 10,
    })

    expect(results.map(row => row.id)).toEqual([namedId, otherId, anonymousId])
  })
})
