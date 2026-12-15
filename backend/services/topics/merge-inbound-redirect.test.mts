import { describe, expect, it } from 'vitest'
import { createTestTopic, createTestUser } from '@voucha/test-helpers'
import { runTopicMergeCompatibilityTestPage } from '@voucha/test-helpers/entities/topic-merge-preflight'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'

describe('topic merge identity preflight', () => {
  it('rejects a merge that would turn an existing topic redirect into a chain', async () => {
    const admin = await createTestUser({ administrator: true })
    const original = await createTestTopic({ user: admin })
    const source = await createTestTopic({ user: admin })
    const destination = await createTestTopic({ user: admin })
    await mergeTopicIdsForTest(admin, original.id, source.id)

    const page = await runTopicMergeCompatibilityTestPage({
      sourceId: source.id,
      destinationId: destination.id,
      position: 0,
      cursor: null,
      limit: 1,
    })
    expect(page.errorCode).toBe('topic_merge_inbound_alias_conflict')
  })
})
