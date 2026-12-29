import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { describe, expect, it } from 'vitest'
import {
  createTestRssFeedItemWithUrl,
  createTestTopic,
  createTestUser,
  insertTestImage,
  insertTestReferralProgram,
  insertTestRssFeedDirect,
} from '@voucha/test-helpers'
import { setTestTopicSurfaceImages } from '@voucha/test-helpers/entities/media-surface-writes'
import { addScoredCategoryTopicRelationToRssFeedItem } from '@voucha/test-helpers/entities/rss-feed-item-category-relations'
import { addRssFeedTopicPublisherType } from '@voucha/test-helpers/entities/rss-feeds-topic-scoring'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { installTestMediaDeliveryEdge } from '@voucha/test-helpers/media-delivery-edge'
import { allowTestTopicSurfaceImageDelivery } from '@voucha/test-helpers/entities/image-surface-placements'
import {
  createTestCopyrightImageFixture,
  createTestCopyrightRestrictionForImage,
} from '@voucha/test-helpers/copyright-surface-target-fixtures'
import { processCopyrightActionIntent } from '@services/copyright-notices'
import { getRssFeedItemByIdCachedBatch } from './rss-feed-items.mts'
import { invalidate } from '@services/entity-cache/invalidate'
import { addAdditionalHostname } from '@services/topics/additional-hostnames'
import { getTopicByAny } from '@services/topics/get'
import { updateTopic } from '@services/topics/update'
import { upsertRssFeedCategories, deleteRssFeedCategories } from '@services/rss-feeds/categories'
import { getRssFeedByIdCachedBatch, searchRssFeedsCached } from './rss-feeds.mts'

async function fixture(rssFeedUrl?: string) {
  const user = await createTestUser({ administrator: true })
  const topic = await createTestTopic({ user })
  const feed = await insertTestRssFeedDirect({ topicId: topic.id, rssFeedUrl })
  async function readFeed() {
    const rows = await settleCacheFills(() =>
      searchRssFeedsCached({ topic_id: topic.id, is_enabled: null, discoverable: null }),
    )
    expect(rows.map(row => row.id)).toEqual([feed.id])
    return rows[0]!
  }
  return { user, topic, feed, readFeed }
}

describe('signed-out feed references', () => {
  it('drops removed topic images after ordinary topic eviction', async () => {
    const { user, topic, readFeed } = await fixture()
    const logoImageId = await insertTestImage(user.id)
    await setTestTopicSurfaceImages(topic.id, { logoImageId })
    expect((await readFeed()).topic.logo_image_id).toBe(logoImageId)
    await setTestTopicSurfaceImages(topic.id, { logoImageId: null })
    await invalidate.topics(topic.id)
    expect((await readFeed()).topic).toMatchObject({
      logo_image_id: null,
      logo_image_placement: null,
    })
  })

  it('removes the public logo placement from a warm feed after a copyright withholding', async () => {
    installTestMediaDeliveryEdge()
    const image = await createTestCopyrightImageFixture('topic-logo-image')
    const topicId = image.ownerId
    const feed = await insertTestRssFeedDirect({ topicId })
    const item = await createTestRssFeedItemWithUrl(feed.id)
    const readItem = async () => {
      const [row] = await settleCacheFills(() => getRssFeedItemByIdCachedBatch([item.id]))
      return [row!.rss_feed, ...row!.rss_feed_sources!].map(source => [
        source.topic.logo_image_id,
        source.topic.logo_image_placement?.image_id ?? null,
      ])
    }
    await allowTestTopicSurfaceImageDelivery({
      topicId,
      imageId: image.imageId,
      surfaceKind: 'topic-logo-image',
    })
    const { withholdIntentId } = await createTestCopyrightRestrictionForImage(image)
    const read = () =>
      settleCacheFills(() =>
        searchRssFeedsCached({ topic_id: topicId, is_enabled: null, discoverable: null }),
      )
    expect((await read())[0]!.topic.logo_image_placement?.image_id).toBe(image.imageId)
    expect(await readItem()).toEqual([
      [image.imageId, image.imageId],
      [image.imageId, image.imageId],
    ])
    expect(await captureScopedTestQueries(readItem)).toEqual([])
    await expect(processCopyrightActionIntent(withholdIntentId)).resolves.toBe('applied')
    expect(await readItem()).toEqual([
      [null, null],
      [null, null],
    ])
    expect((await read())[0]!.topic.logo_image_placement).toBeNull()
  })

  it('omits withheld category topic images on warm and cold item reads', async () => {
    installTestMediaDeliveryEdge()
    const image = await createTestCopyrightImageFixture('topic-logo-image')
    const { feed } = await fixture()
    const item = await createTestRssFeedItemWithUrl(feed.id)
    await addScoredCategoryTopicRelationToRssFeedItem(item.id, image.ownerId)
    await allowTestTopicSurfaceImageDelivery({
      topicId: image.ownerId,
      imageId: image.imageId,
      surfaceKind: 'topic-logo-image',
    })
    const { withholdIntentId } = await createTestCopyrightRestrictionForImage(image)
    async function readCategory() {
      const [row] = await settleCacheFills(() => getRssFeedItemByIdCachedBatch([item.id]))
      expect(row!.categories).toMatchObject([{ topic: { id: image.ownerId } }])
      return row!.categories[0]!.topic!
    }
    await readCategory()
    await expect(processCopyrightActionIntent(withholdIntentId)).resolves.toBe('applied')
    async function checkCategory() {
      const topic = await readCategory()
      expect(topic).not.toHaveProperty('logo_image_id')
      expect(topic).not.toHaveProperty('logo_image_placement')
      expect(topic).not.toHaveProperty('hero_image_id')
      expect(topic).not.toHaveProperty('hero_image_placement')
    }
    expect(await captureScopedTestQueries(checkCategory)).toEqual([])
    await invalidate.rss_feed_items(item.id)
    expect(await captureScopedTestQueries(checkCategory)).toHaveLength(1)
  })

  it('refreshes the referral program slug on a warm feed', async () => {
    const user = await createTestUser({ administrator: true })
    const topic = await createTestTopic({ user })
    const program = (await getTopicByAny(
      await insertTestReferralProgram({ createdById: user.id }),
    ))!
    await updateTopic(user, (await getTopicByAny(topic.id))!, { referral_program_id: program.id })
    const feed = await insertTestRssFeedDirect({ topicId: topic.id })
    const readFeed = async () =>
      (await settleCacheFills(() => getRssFeedByIdCachedBatch([feed.id])))[0]!
    expect((await readFeed()).topic.referral_program_slug).toBe(program.slug)
    expect(await captureScopedTestQueries(readFeed)).toEqual([])
    const slug = `${program.slug}-edited`
    await updateTopic(user, (await getTopicByAny(program.id))!, { slug })
    expect((await readFeed()).topic.referral_program_slug).toBe(slug)
  })

  it('refreshes the feed topic after an ordinary edit', async () => {
    const { user, topic, readFeed } = await fixture()
    const before = await readFeed()
    const item = await createTestRssFeedItemWithUrl(before.id)
    const readItem = async () =>
      (await settleCacheFills(() => getRssFeedItemByIdCachedBatch([item.id])))[0]!
    expect((await readItem()).rss_feed.topic.name).toBe(before.topic.name)
    const name = `${before.topic.name} edited`
    await updateTopic(user, (await getTopicByAny(topic.id))!, { name })
    expect((await readItem()).rss_feed.topic.name).toBe(name)
    expect((await readFeed()).topic.name).toBe(name)
  })

  it('serves warm references without SQL and refreshes publisher type names', async () => {
    const { user, topic, readFeed } = await fixture()
    const publisher = await createTestTopic({ user })
    await addRssFeedTopicPublisherType(topic.id, publisher.id)
    const before = await readFeed()
    expect(await captureScopedTestQueries(() => getRssFeedByIdCachedBatch([before.id]))).toEqual([])
    const name = `${before.publisher_type!.name} edited`
    await updateTopic(user, (await getTopicByAny(publisher.id))!, { name })
    expect((await readFeed()).publisher_type?.name).toBe(name)
  })

  it('refreshes the topic linked to the feed URL hostname', async () => {
    const { user, topic, readFeed } = await fixture(
      `https://feed-${crypto.randomUUID()}.example.com/rss`,
    )
    const host = (await readFeed()).rss_feed_url.hostname
    expect(host.topic_id).toBeNull()
    await addAdditionalHostname(topic.id, host.hostname, user.id)
    expect((await readFeed()).rss_feed_url.hostname.topic_id).toBe(topic.id)
  })

  it('refreshes category membership on addition and removal', async () => {
    const { feed, readFeed } = await fixture()
    expect((await readFeed()).categories).toEqual([])
    await upsertRssFeedCategories(feed.id, ['Music'])
    expect((await readFeed()).categories).toMatchObject([{ category_text: 'music' }])
    await deleteRssFeedCategories(feed.id)
    expect((await readFeed()).categories).toEqual([])
  })

  it('refreshes a renamed category slug', async () => {
    const { user, feed, readFeed } = await fixture()
    const category = await createTestTopic({ user })
    await upsertRssFeedCategories(feed.id, [category.slug])
    expect((await readFeed()).categories).toMatchObject([{ topic_slug: category.slug }])
    const slug = `${category.slug}-edited`
    await updateTopic(user, (await getTopicByAny(category.id))!, { slug })
    expect((await readFeed()).categories).toMatchObject([{ topic_slug: slug }])
  })
})
