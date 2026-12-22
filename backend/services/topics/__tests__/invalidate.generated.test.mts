import { it, expect, describe } from 'vitest'
import { invalidate } from '@services/entity-cache/invalidate'
import { caches } from '@services/entity-cache/caches'
import { createTestUser, softDeleteTopic, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createTopic } from '../create.mts'
import { getTopicByAny } from '../get.mts'
import type { Topic } from '../types.mts'

const getTopicByAnyCached = caches.topics.cacheGetByAny(getTopicByAny)

describe('invalidate.generated (topics)', () => {
  it('invalidate.topics handles empty input', async () => {
    await expect(invalidate.topics()).resolves.toBeUndefined()
  })

  it('invalidate.topics handles non-existent topic gracefully', async () => {
    const fakeId = '00000000-0000-0000-0000-000000000000'
    await expect(invalidate.topics(fakeId)).resolves.toBeUndefined()
  })

  it('invalidate.topics chunks large alias batches', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const aliases = Array.from({ length: 501 }, (_, index) => `missing-topic-${random}-${index}`)

    await expect(invalidate.topics(...aliases)).resolves.toBeUndefined()
  })

  it('invalidate.topics case-insensitive keys resolve to same cache and invalidate properly', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTopic(user!, WEB_PROVENANCE, {
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
    })
    // Populate cache with lowercase key
    await getTopicByAnyCached(topic.id)
    await getTopicByAnyCached(topic.slug)

    // Verify uppercase key resolves to same cache
    const cached1 = (await getTopicByAnyCached(topic.id.toUpperCase())) as Topic | null
    expect(cached1!.id).toBe(topic.id)

    // Invalidate with uppercase key
    await invalidate.topics(topic.id.toUpperCase())

    // Both lowercase and uppercase should be invalidated
    const result1 = (await getTopicByAnyCached(topic.id)) as Topic | null
    const result2 = (await getTopicByAnyCached(topic.id.toUpperCase())) as Topic | null

    // Should refetch (cache was cleared)
    expect(result1!.id).toBe(topic.id)
    expect(result2!.id).toBe(topic.id)
  })

  it('invalidate.topics clears slug cache for soft-deleted topic when invalidating by id', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTopic(user!, WEB_PROVENANCE, {
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
    })
    // Populate slug cache before deletion
    const cached = (await getTopicByAnyCached(topic.slug)) as Topic | null
    expect(cached!.id).toBe(topic.id)

    // Soft-delete the topic
    await softDeleteTopic(topic.id, user!.id)

    // Invalidate by id only - slug cache must also be cleared
    await invalidate.topics(topic.id)

    // Slug cache should be cleared, refetch returns null (deleted topic)
    const result = await getTopicByAnyCached(topic.slug)
    expect(result).toBeNull()
  })

  it('invalidate.topics clears id cache for soft-deleted topic when invalidating by slug', async () => {
    const user = await createTestUser({ administrator: true })
    const random = Math.random().toString(36).slice(2, 15)
    const topic = await createTopic(user!, WEB_PROVENANCE, {
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
    })
    // Populate id cache before deletion
    const cached = (await getTopicByAnyCached(topic.id)) as Topic | null
    expect(cached!.id).toBe(topic.id)

    // Soft-delete the topic
    await softDeleteTopic(topic.id, user!.id)

    // Invalidate by slug only - id cache must also be cleared
    await invalidate.topics(topic.slug)

    // Id cache should be cleared, refetch returns null (deleted topic)
    const result = await getTopicByAnyCached(topic.id)
    expect(result).toBeNull()
  })
})
