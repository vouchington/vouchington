import { beforeAll, describe, expect, it } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { createTopic } from './create.mts'
import { getReferralProgramAttributes } from './referral-programs.mts'
import { updateTopic } from './update.mts'
import { assertUserReferenceTopicExists } from './user-reference-topic-validation.mts'

const uniqueSlug = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 12)}`

describe('ensureTopicTypeAttributes', () => {
  let administrator: PrivateUser

  beforeAll(async () => {
    administrator = await createTestUser({ administrator: true })
  })

  it.each(['rewards_program', 'rewards_program_status'] as const)(
    'lets members reference a new %s before staff edit it',
    async topicType => {
      const slug = uniqueSlug('created')
      const topic = await createTopic(administrator, WEB_PROVENANCE, {
        name: slug,
        slug,
        topic_type: topicType,
      })

      await expect(
        assertUserReferenceTopicExists(topic.id, topicType, 'Invalid reference'),
      ).resolves.toBeUndefined()
    },
  )

  it('lets members reference a topic that becomes a rewards program status', async () => {
    const slug = uniqueSlug('became-status')
    const topic = await createTopic(administrator, WEB_PROVENANCE, { name: slug, slug })
    await updateTopic(administrator, topic, { topic_type: 'rewards_program_status' })

    await expect(
      assertUserReferenceTopicExists(topic.id, 'rewards_program_status', 'Invalid reference'),
    ).resolves.toBeUndefined()
  })

  it('does not turn on a referral program when its topic is created', async () => {
    const slug = uniqueSlug('created-referral')
    const program = await createTopic(administrator, WEB_PROVENANCE, {
      name: slug,
      slug,
      topic_type: 'referral_program',
    })

    await expect(getReferralProgramAttributes(program)).resolves.toBeNull()
  })
})
