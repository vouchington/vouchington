import * as listeners from '@queues/entity-listeners/enqueues'
import { observeReplicaStatements } from '@voucha/test-helpers/replica-statements'
import { describe, expect, it, vi } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createTestTopicRecommendation } from '@voucha/test-helpers/topic-recommendation-fixtures'
import { getTopicByAny } from '@services/topics/get'
import { prepareTopicRecommendation } from './create-topic-recommendation.mts'
import { approveTopicRecommendation } from './approve-topic-recommendation.mts'

describe('topic recommendation approval transaction ownership', () => {
  it('commits approval and the created topic through its owned transaction', async () => {
    const admin = await createTestUser({ administrator: true })
    const suffix = crypto.randomUUID()
    const slug = `approval-owned-${suffix}`
    const recommendation = await createTestTopicRecommendation(
      prepareTopicRecommendation,
      admin,
      WEB_PROVENANCE,
      { markdown: 'Owned approval', topic_title: `Owned ${suffix}`, topic_slug: slug },
    )

    // The post-update listener also calls getPostByAny independently of the response.
    const update = vi.spyOn(listeners, 'enqueueOnPostUpdated').mockResolvedValue(undefined)
    try {
      const expectReplicaReads = observeReplicaStatements('getPostByAny')
      const approved = await approveTopicRecommendation(admin, WEB_PROVENANCE, recommendation)
      expectReplicaReads()

      expect(approved.recommendation.topic_recommendation.status).toBe('approved')
      expect(approved.topic_slug).toBe(slug)
      expect(approved.topic_type).toBe('topic')
      await expect(getTopicByAny(approved.topic_id)).resolves.toMatchObject({
        id: approved.topic_id,
        slug,
        name: `Owned ${suffix}`,
      })
    } finally {
      update.mockRestore()
    }
  })
})
