import { it, expect, describe, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { updateTopic } from './update.mts'
import { getTopicByAny } from './get.mts'
import { getTopicByAnyCached } from './get-cached.mts'
import { createTestUser, insertTestTopic } from '@voucha/test-helpers'
import { ValkeyBloomFilter } from '@data-stores/valkey'
import { entityCacheBloomFilters } from '@services/entity-cache/bloom-filter-instances'
import { normalizeKey } from '@ts-shared/utils/strings'
import { mergeTopicForTest } from '@voucha/test-helpers/entities/topics/deletion'
import { settleTopicMergeOperationForTest } from '@voucha/test-helpers/merge-topics'
import { createTopicMergeOperation } from './merge-operations.mts'
describe('updateTopic', () => {
  it('sets and clears the experience template facet independently of the topic type', async () => {
    const admin = await createTestUser({ administrator: true })
    const suffix = randomUUID()
    const topicId = await insertTestTopic({
      name: `Template facet ${suffix}`,
      slug: `template-facet-${suffix}`,
      createdById: admin.id,
    })
    const topic = (await getTopicByAny(topicId))!

    const configured = (await updateTopic(admin, topic, { experience_template_key: 'employer' }))!
    expect(configured).toMatchObject({ topic_type: 'topic', experience_template_key: 'employer' })

    await updateTopic(admin, configured, { experience_template_key: null })
    expect(await getTopicByAny(topicId)).toMatchObject({
      topic_type: 'topic',
      experience_template_key: null,
    })
  })

  it('rejects image placement changes when a read topic was merged before the update', async () => {
    const user = await createTestUser({ administrator: true })
    const suffix = randomUUID()
    const sourceId = await insertTestTopic({
      name: `Stale source ${suffix}`,
      slug: `stale-source-${suffix}`,
      createdById: user!.id,
    })
    const destinationId = await insertTestTopic({
      name: `Stale destination ${suffix}`,
      slug: `stale-destination-${suffix}`,
      createdById: user!.id,
    })
    const staleTopic = await getTopicByAny(sourceId)
    await mergeTopicForTest(sourceId, destinationId, user!.id)

    await expect(updateTopic(user!, staleTopic!, { logo_image_id: null })).rejects.toMatchObject({
      status: 409,
    })
  })

  it('rejects image placement while the topic has a reserved merge and after redirect', async () => {
    const user = await createTestUser({ administrator: true })
    const suffix = randomUUID()
    const destinationId = await insertTestTopic({
      name: `Concurrent destination ${suffix}`,
      slug: `concurrent-destination-${suffix}`,
      createdById: user!.id,
    })
    const sourceId = await insertTestTopic({
      name: `Concurrent source ${suffix}`,
      slug: `concurrent-source-${suffix}`,
      createdById: user!.id,
    })
    const source = await getTopicByAny(sourceId)
    const destination = await getTopicByAny(destinationId)
    const operation = await createTopicMergeOperation(user!, source!, destination!)
    await expect(updateTopic(user!, source!, { logo_image_id: null })).rejects.toMatchObject({
      status: 409,
    })
    await settleTopicMergeOperationForTest(user!, sourceId, operation.id)
    await expect(updateTopic(user!, source!, { logo_image_id: null })).rejects.toMatchObject({
      status: 409,
    })
  })

  it('invalidates the cached lookup by the old name when a topic is renamed', async () => {
    const user = await createTestUser({ administrator: true })
    const suffix = randomUUID()
    const oldName = `Rename Old ${suffix}`
    const newName = `Rename New ${suffix}`
    const topicId = await insertTestTopic({
      name: oldName,
      slug: `rename-${suffix}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    expect((await getTopicByAnyCached(oldName))?.id).toBe(topicId)

    await updateTopic(user!, topic!, { name: newName })

    expect(await getTopicByAnyCached(oldName)).toBeNull()
    expect((await getTopicByAnyCached(newName))?.id).toBe(topicId)
  })

  it('updates topic name', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    const updatedTopic = await updateTopic(user!, topic!, { name: `Updated Name ${random}` })

    expect(updatedTopic!.name).toBe(`Updated Name ${random}`)
  })

  it('updates topic slug', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    const newSlug = `updated-slug-${random}`
    const updatedTopic = await updateTopic(user!, topic!, { slug: newSlug })

    expect(updatedTopic!.slug).toBe(newSlug)
  })

  it('updates topic markdown', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    const updatedTopic = await updateTopic(user!, topic!, { markdown: 'Updated markdown content' })

    expect(updatedTopic!.markdown).toBe('Updated markdown content')
  })

  it('updateTopic adds new slug to topics bloom filter', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      createdById: user!.id,
    })
    const originalTopicsBloomFilter = entityCacheBloomFilters.topics
    const originalConfig = originalTopicsBloomFilter.getConfig()
    const testTopicsBloomFilter = new ValkeyBloomFilter({
      name: `topics-update-test-${random}`,
      capacity: 1_000,
      errorRate: originalConfig.errorRate,
      batchSize: originalConfig.batchSize,
    })

    const topic = await getTopicByAny(topicId)
    const newSlug = `bloom-slug-${random}`
    const normalizedNewSlug = normalizeKey(newSlug)

    entityCacheBloomFilters.topics = testTopicsBloomFilter
    const bloomAdd = vi.spyOn(testTopicsBloomFilter, 'add')
    try {
      await testTopicsBloomFilter.delete()
      await testTopicsBloomFilter.ensureExists()

      await updateTopic(user!, topic!, { slug: newSlug })
      await Promise.all(
        bloomAdd.mock.results.flatMap(result =>
          result.type === 'return' ? [Promise.resolve(result.value)] : [],
        ),
      )

      expect(await testTopicsBloomFilter.exists(normalizedNewSlug)).toBe(true)
    } finally {
      entityCacheBloomFilters.topics = originalTopicsBloomFilter
      await testTopicsBloomFilter.delete().catch(() => {})
    }
  })

  it('sets updated_by_id to updater user', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const creator = await createTestUser({ administrator: true })
    const updater = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Test Topic ${random}`,
      slug: `test-topic-${random}`,
      createdById: creator!.id,
    })
    const topic = await getTopicByAny(topicId)
    const updatedTopic = await updateTopic(updater!, topic!, {
      name: `Updated by different user ${random}`,
    })

    expect(updatedTopic).toBeDefined()
    expect(updatedTopic?.updated_by?.id).toBe(updater!.id)
  })

  it('persists noindex and should_allow_reviews flags', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Flags Topic ${random}`,
      slug: `flags-topic-${random}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    const updatedTopic = await updateTopic(user!, topic!, {
      is_noindexed: true,
      should_allow_reviews: false,
    })

    expect(updatedTopic!.is_noindexed).toBe(true)
    expect(updatedTopic!.should_allow_reviews).toBe(false)

    const reloaded = await getTopicByAny(topicId)
    expect(reloaded!.is_noindexed).toBe(true)
    expect(reloaded!.should_allow_reviews).toBe(false)
  })

  it('rejects a non-boolean noindex with 422', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Flags Topic ${random}`,
      slug: `flags-noindex-${random}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    await expect(
      updateTopic(user!, topic!, { is_noindexed: 'yes' as unknown as boolean }),
    ).rejects.toMatchObject({ status: 422, message: 'is_noindexed must be a boolean' })
  })

  it('rejects a non-boolean should_allow_reviews with 422', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Flags Topic ${random}`,
      slug: `flags-allow-reviews-${random}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    await expect(
      updateTopic(user!, topic!, { should_allow_reviews: 1 as unknown as boolean }),
    ).rejects.toMatchObject({ status: 422, message: 'should_allow_reviews must be a boolean' })
  })

  it('rejects changing topic_type to a removed type with 422', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Removed Type Topic ${random}`,
      slug: `removed-type-${random}`,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)
    await expect(
      updateTopic(user!, topic!, {
        topic_type: 'brand' as unknown as NonNullable<typeof topic>['topic_type'],
      }),
    ).rejects.toMatchObject({ status: 422, message: 'Invalid topic type: brand' })
  })

  it('resolves the old and new slug after the slug changes', async () => {
    const random = Math.random().toString(36).slice(2, 15)
    const user = await createTestUser({ administrator: true })
    const originalSlug = `lookup-topic-${random}`
    const topicId = await insertTestTopic({
      name: `Lookup Topic ${random}`,
      slug: originalSlug,
      createdById: user!.id,
    })
    const topic = await getTopicByAny(topicId)

    const newSlug = `lookup-topic-updated-${random}`
    await updateTopic(user!, topic!, { slug: newSlug })

    const oldLookup = await topicIdForReference(originalSlug)
    const newLookup = await topicIdForReference(newSlug)

    expect(oldLookup).toBe(topicId)
    expect(newLookup).toBe(topicId)
  })
})

async function topicIdForReference(reference: string): Promise<string | null> {
  const topic = await getTopicByAny(reference)
  return topic?.id ?? null
}
