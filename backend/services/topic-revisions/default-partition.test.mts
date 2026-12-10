import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { readTestTopicRevisionChild } from '@voucha/test-helpers/entities/topic-revisions'
import { createTopicRevision } from './index.mts'

describe('topic revision storage', () => {
  it('routes a new revision to the default child', async () => {
    const admin = await createTestUser({ administrator: true })
    const suffix = crypto.randomUUID()
    const topicId = await insertTestTopic({
      name: `Topic revision ${suffix}`,
      slug: `topic-revision-default-${suffix}`,
      createdById: admin.id,
    })
    const revision = await createTopicRevision(
      topicId,
      'update',
      { markdown: { before: '', after: 'Current content' } },
      admin.id,
    )
    expect(await readTestTopicRevisionChild(revision.id)).toBe('topic_revisions_default')
  })
})
