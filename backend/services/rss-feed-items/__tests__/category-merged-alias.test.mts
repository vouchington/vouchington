import { insertTopicAliasForTest } from '@voucha/test-helpers/sql-topics'
import { createTestUser, insertTestTopic, mergeTopicForTest } from '@voucha/test-helpers'
import { registerTestRssCategoryIdentity } from '@voucha/test-helpers/entities/rss-category-identities'
import { describe, expect, it } from 'vitest'
import { resolveRssFeedCategoryTopics } from '../../rss-feeds/category-topic-resolution.mts'
import { readCategoryDataChunk } from '../category-data.mts'

describe('RSS category topic resolution', () => {
  it('ignores merged aliases and keeps live name matches for feed and item categories', async () => {
    const { id: createdById } = await createTestUser()
    const key = crypto.randomUUID()
    const alias = `alias-${key}`
    const name = `name-${key}`
    const source = await insertTestTopic({
      createdById,
      name: `Source ${key}`,
      slug: `source-${key}`,
    })
    const destination = await insertTestTopic({
      createdById,
      name: `Destination ${key}`,
      slug: `destination-${key}`,
    })
    const fallback = await insertTestTopic({ createdById, name, slug: `fallback-${key}` })
    await insertTopicAliasForTest(source, alias)
    await insertTopicAliasForTest(source, name)
    await mergeTopicForTest(source, destination, createdById)
    const aliasId = await registerTestRssCategoryIdentity(alias)
    const nameId = await registerTestRssCategoryIdentity(name)

    const feed = await resolveRssFeedCategoryTopics(crypto.randomUUID(), [alias, name])
    const items = await readCategoryDataChunk(
      [alias, name].map(category => ({
        rss_feed_item_id: crypto.randomUUID(),
        category,
        hashtag_alias: null,
      })),
    )
    expect.soft(feed.find(row => row.category_identity_id === aliasId)?.topic_id).toBeNull()
    expect.soft(feed.find(row => row.category_identity_id === nameId)?.topic_id).toBe(fallback)
    expect.soft(items.find(row => row.category_text === alias)?.new_topic_id).toBeNull()
    expect.soft(items.find(row => row.category_text === name)?.new_topic_id).toBe(fallback)
  })
})
