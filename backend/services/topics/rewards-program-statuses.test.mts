import { it, beforeAll, describe } from 'vitest'
import assert from 'node:assert/strict'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { getRewardsProgramStatusAttributesCached } from './attributes-cached.mts'
import { updateRewardsProgramStatusAttributes } from './rewards-program-statuses.mts'
import { updateRewardsProgramAttributes } from './rewards-programs.mts'
import type { Topic } from './types.mts'
import type { PrivateUser } from '@services/users/types'

describe('rewards-program-statuses', () => {
  let user: PrivateUser
  let statusId: string | null = null
  let rewardsProgramId: string | null = null

  beforeAll(async () => {
    user = await createTestUser({ administrator: true })

    const randomSuffix = Math.random().toString(36).slice(7)

    // Create a rewards program first
    rewardsProgramId = await insertTestTopic({
      name: `Test Rewards Program ${randomSuffix}`,
      slug: `test-rewards-program-${randomSuffix}`,
      createdById: user.id,
      topicType: 'rewards_program',
    })
    // Insert a row into rewards_program_topics so we can reference it
    const rewardsProgramTopic = {
      id: rewardsProgramId,
      topic_type: 'rewards_program' as const,
    } as unknown as Topic
    await updateRewardsProgramAttributes(user, rewardsProgramTopic, { company_topic_id: null })

    statusId = await insertTestTopic({
      name: `Test Status ${randomSuffix}`,
      slug: `test-status-${randomSuffix}`,
      createdById: user.id,
      topicType: 'rewards_program_status',
    })
  })
  it('getRewardsProgramStatusAttributesCached returns null for non-existent status', async () => {
    const topic = {
      id: statusId!,
      topic_type: 'rewards_program_status' as const,
      rewards_program_id: null,
    } as unknown as Topic

    const attributes = await getRewardsProgramStatusAttributesCached(topic)
    assert.equal(attributes, null)
  })

  it('updateRewardsProgramStatusAttributes creates new attributes', async () => {
    const topic = {
      id: statusId!,
      topic_type: 'rewards_program_status' as const,
      rewards_program_id: null,
    } as unknown as Topic

    const attributes = await updateRewardsProgramStatusAttributes(user, topic, {
      order_index: 5,
    })

    assert.ok(attributes)
    assert.equal(attributes.order_index, 5)
  })

  it('getRewardsProgramStatusAttributesCached returns existing attributes', async () => {
    const topic = {
      id: statusId!,
      topic_type: 'rewards_program_status' as const,
      rewards_program_id: null,
    } as unknown as Topic

    const attributes = await getRewardsProgramStatusAttributesCached(topic)

    assert.ok(attributes)
    assert.equal(attributes.order_index, 5)
  })

  it('updateRewardsProgramStatusAttributes updates existing attributes', async () => {
    const topic = {
      id: statusId!,
      topic_type: 'rewards_program_status' as const,
      rewards_program_id: null,
    } as unknown as Topic

    const attributes = await updateRewardsProgramStatusAttributes(user, topic, {
      order_index: 10,
    })

    assert.ok(attributes)
    assert.equal(attributes.order_index, 10)
  })

  it('updateRewardsProgramStatusAttributes rejects unauthenticated users', async () => {
    const topic = {
      id: statusId!,
      topic_type: 'rewards_program_status' as const,
      rewards_program_id: null,
    } as unknown as Topic

    try {
      await updateRewardsProgramStatusAttributes(null, topic, { order_index: 1 })
      assert.fail('Should have thrown')
    } catch (err: unknown) {
      assert.ok(err && typeof err === 'object' && 'status' in err)
      assert.equal(err.status, 401)
    }
  })

  it('updateRewardsProgramStatusAttributes rejects non-status topics', async () => {
    const nonStatusTopic = {
      id: rewardsProgramId!,
      topic_type: 'rewards_program' as const,
      rewards_program_id: null,
    } as unknown as Topic

    try {
      await updateRewardsProgramStatusAttributes(user, nonStatusTopic, { order_index: 1 })
      assert.fail('Should have thrown')
    } catch (err: unknown) {
      assert.ok(err && typeof err === 'object' && 'status' in err)
      assert.equal(err.status, 400)
    }
  })
})
