import { it, expect, describe } from 'vitest'
import { invalidate } from '@services/entity-cache/invalidate'
import { caches } from '@services/entity-cache/caches'
import { createTestUser, insertTestTopic, softDeleteTopic } from '@voucha/test-helpers'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { getTopicByAny } from '../get.mts'

const getTopicByAnyCached = caches.topics.cacheGetByAny(getTopicByAny)

/** Inserts the row directly: createTopic evicts its keys, which blocks caching them for a minute. */
async function insertTopicForCaching() {
  const user = await createTestUser()
  const slug = `test-topic-${Math.random().toString(36).slice(2, 15)}`
  const id = await insertTestTopic({ name: slug, slug, createdById: user.id })
  return { topic: { id, slug }, user }
}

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

  it('invalidate.topics evicts the cached topic when given an upper-case id', async () => {
    const { topic, user } = await insertTopicForCaching()
    await settleCacheFills(() => getTopicByAnyCached(topic.id))

    // The helper writes past the cache, so the read still returns the stale topic.
    await softDeleteTopic(topic.id, user.id)
    expect(await getTopicByAnyCached(topic.id)).toMatchObject({ id: topic.id })

    await invalidate.topics(topic.id.toUpperCase())

    expect(await getTopicByAnyCached(topic.id)).toBeNull()
  })

  it('invalidate.topics clears slug cache for soft-deleted topic when invalidating by id', async () => {
    const { topic, user } = await insertTopicForCaching()
    await settleCacheFills(() => getTopicByAnyCached(topic.slug))

    // The helper writes past the cache, so the read still returns the stale topic.
    await softDeleteTopic(topic.id, user.id)
    expect(await getTopicByAnyCached(topic.slug)).toMatchObject({ id: topic.id })

    await invalidate.topics(topic.id)

    expect(await getTopicByAnyCached(topic.slug)).toBeNull()
  })

  it('invalidate.topics clears id cache for soft-deleted topic when invalidating by slug', async () => {
    const { topic, user } = await insertTopicForCaching()
    await settleCacheFills(() => getTopicByAnyCached(topic.id))

    // The helper writes past the cache, so the read still returns the stale topic.
    await softDeleteTopic(topic.id, user.id)
    expect(await getTopicByAnyCached(topic.id)).toMatchObject({ id: topic.id })

    await invalidate.topics(topic.slug)

    expect(await getTopicByAnyCached(topic.id)).toBeNull()
  })
})
