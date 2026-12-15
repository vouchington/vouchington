import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestTopic,
  mergeTopicForTest,
  softDeleteTopic,
} from '@voucha/test-helpers'
import { assertUserReferenceTopicExists } from './user-reference-topic-validation.mts'

function createCard(createdById: string) {
  const slug = `reference-card-${crypto.randomUUID()}`
  return insertTestTopic({ name: slug, slug, createdById, topicType: 'card' })
}

describe('user topic references', () => {
  it('treats a deleted card as missing', async () => {
    const user = await createTestUser({ administrator: true })
    const cardId = await createCard(user.id)
    await softDeleteTopic(cardId, user.id)

    await expect(
      assertUserReferenceTopicExists(cardId, 'card', 'Invalid card_topic_id'),
    ).rejects.toMatchObject({
      status: 404,
      message: 'Topic not found',
    })
  })

  it('reports a merged source before checking the requested type', async () => {
    const user = await createTestUser({ administrator: true })
    const source = await createCard(user.id)
    const destination = await createCard(user.id)
    await mergeTopicForTest(source, destination, user.id)

    await expect(
      assertUserReferenceTopicExists(source, 'referral_program', 'Invalid referral program'),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Topic has already been merged',
    })
  })
})
