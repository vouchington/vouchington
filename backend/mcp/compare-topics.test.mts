import { beforeAll, describe, expect, it } from 'vitest'
import compareTopicsTool from './compare-topics.mts'
import {
  insertTestCardTopicsWithExperiences,
  type CardTopicExperienceFixture,
  type CardTopicFixture,
} from '@voucha/test-helpers/entities/card-topic-experiences'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import type { PrivateUser } from '@services/users/types'

const suffix = crypto.randomUUID().slice(0, 8)

const topics: readonly CardTopicFixture[] = [
  { name: `Compare Topic A ${suffix}`, slug: `compare-topic-a-${suffix}` },
  { name: `Compare Topic B ${suffix}`, slug: `compare-topic-b-${suffix}` },
]

const experiences: readonly CardTopicExperienceFixture[] = [
  // Topic A: 2 approved, 1 denied
  {
    title: `Compare A Approved 1 ${suffix}`,
    slug: `cmp-a-approved-1-${suffix}`,
    topicIndex: 0,
    vertical: 'credit_card',
    result: 'approved',
    creditScoreRange: '670-739',
  },
  {
    title: `Compare A Approved 2 ${suffix}`,
    slug: `cmp-a-approved-2-${suffix}`,
    topicIndex: 0,
    vertical: 'credit_card',
    result: 'approved',
    creditScoreRange: '740-799',
  },
  {
    title: `Compare A Denied ${suffix}`,
    slug: `cmp-a-denied-${suffix}`,
    topicIndex: 0,
    vertical: 'credit_card',
    result: 'denied',
  },
  // Topic B: 1 approved, 2 denied
  {
    title: `Compare B Approved ${suffix}`,
    slug: `cmp-b-approved-${suffix}`,
    topicIndex: 1,
    vertical: 'credit_card',
    result: 'approved',
  },
  {
    title: `Compare B Denied 1 ${suffix}`,
    slug: `cmp-b-denied-1-${suffix}`,
    topicIndex: 1,
    vertical: 'credit_card',
    result: 'denied',
  },
  {
    title: `Compare B Denied 2 ${suffix}`,
    slug: `cmp-b-denied-2-${suffix}`,
    topicIndex: 1,
    vertical: 'credit_card',
    result: 'denied',
  },
]

describe('read_topic.compare tool — real DB', () => {
  let user: PrivateUser
  let topicIdA: string
  let topicIdB: string

  beforeAll(async () => {
    const seeded = await insertTestCardTopicsWithExperiences({ topics, experiences })
    user = seeded.user
    topicIdA = seeded.topicIds[0]
    topicIdB = seeded.topicIds[1]
  })

  it('returns success with topic_a and topic_b', async () => {
    const execute = compareTopicsTool.function(user)
    const result = await execute({ topic_id_a: topicIdA, topic_id_b: topicIdB })

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.topic_a).toBeDefined()
    expect(result.topic_b).toBeDefined()
  })

  it('includes topic_id in each comparison', async () => {
    const execute = compareTopicsTool.function(user)
    const result = await execute({ topic_id_a: topicIdA, topic_id_b: topicIdB })

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.topic_a.topic_id).toBe(topicIdA)
    expect(result.topic_b.topic_id).toBe(topicIdB)
  })

  it('includes each topic name', async () => {
    const execute = compareTopicsTool.function(user)
    const result = await execute({ topic_id_a: topicIdA, topic_id_b: topicIdB })

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.topic_a.topic_name).toContain('<external-content')
    expect(result.topic_b.topic_name).toContain('<external-content')
    expect(result.topic_a.topic_name).toContain(`Compare Topic A ${suffix}`)
    expect(result.topic_b.topic_name).toContain(`Compare Topic B ${suffix}`)
  })

  it('accepts topic slugs and returns the resolved ids', async () => {
    const execute = compareTopicsTool.function(user)
    const result = await execute({
      topic_id_a: `compare-topic-a-${suffix}`,
      topic_id_b: `compare-topic-b-${suffix}`,
    })

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.topic_a.topic_id).toBe(topicIdA)
    expect(result.topic_b.topic_id).toBe(topicIdB)
    expect(result.topic_a.approved_count).toBeGreaterThanOrEqual(2)
  })

  it.each([
    ['first', () => ({ topic_id_a: `missing-topic-${suffix}`, topic_id_b: topicIdB })],
    ['second', () => ({ topic_id_a: topicIdA, topic_id_b: `missing-topic-${suffix}` })],
  ])('reports a missing %s topic', async (_, args) => {
    const result = await compareTopicsTool.function(user)(args())

    expect(result).toEqual({ success: false, error: 'Topic not found' })
  })

  it('topic_a has higher approval rate than topic_b', async () => {
    const execute = compareTopicsTool.function(user)
    const result = await execute({ topic_id_a: topicIdA, topic_id_b: topicIdB })

    expect(result.success).toBe(true)
    if (!result.success) return
    // topic_a: 2/3 approved ~66%, topic_b: 1/3 approved ~33%
    expect(result.topic_a.approved_count).toBeGreaterThanOrEqual(2)
    expect(result.topic_b.denied_count).toBeGreaterThanOrEqual(2)

    expect(result.topic_a.approval_rate).not.toBeNull()
    expect(result.topic_b.approval_rate).not.toBeNull()
    expect(result.topic_a.approval_rate!).toBeGreaterThan(result.topic_b.approval_rate!)
  })

  it('returns zeros for topic with no experiences', async () => {
    const emptyTopicId = await insertTestTopic({
      name: `Compare Empty Topic ${suffix}`,
      slug: `compare-empty-topic-${suffix}`,
      createdById: user.id,
    })

    const execute = compareTopicsTool.function(user)
    const result = await execute({ topic_id_a: topicIdA, topic_id_b: emptyTopicId })

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.topic_b.total_count).toBe(0)
    expect(result.topic_b.approval_rate).toBeNull()
  })

  it('includes all insight fields in each comparison', async () => {
    const execute = compareTopicsTool.function(user)
    const result = await execute({ topic_id_a: topicIdA, topic_id_b: topicIdB })

    expect(result.success).toBe(true)
    if (!result.success) return
    for (const topic of [result.topic_a, result.topic_b]) {
      expect(topic).toHaveProperty('total_count')
      expect(topic).toHaveProperty('approved_count')
      expect(topic).toHaveProperty('denied_count')
      expect(topic).toHaveProperty('pending_count')
      expect(topic).toHaveProperty('approval_rate')
      expect(topic).toHaveProperty('median_credit_limits')
      expect(topic).toHaveProperty('credit_score_distribution')
    }
  })
})
