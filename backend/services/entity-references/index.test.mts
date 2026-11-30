import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestCommunity } from '@voucha/test-helpers/entities/communities'
import { insertTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import { insertTestTopic } from '@voucha/test-helpers/entities/topics'
import { mergeTopicForTest, softDeleteTopic } from '@voucha/test-helpers/entities/topics/deletion'
import { createTestUserDirect, createTestUsername } from '@voucha/test-helpers/entities/users'
import { insertTopicAliasForTest } from '@voucha/test-helpers/sql-topics'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { getCommunitiesByReferenceBatch } from '@services/communities/resolve-references'
import { getUsersByReferenceBatch } from '@services/users/resolve-references'
import { canonicalEntityIds, canonicalEntityIdsByType, requireEntityIds } from './index.mts'
import { resolvePosts } from './resolve-post.mts'
import { resolveRssFeeds } from './resolve-rss-feed.mts'
import { resolveTopics } from './resolve-topic.mts'

const TOPIC_LOOKUP = 'getTopicsByReferenceBatch'

describe('entity reference resolvers', () => {
  it('prefers a slug over another topic exact name', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const shared = `shared-${suffix}`
    const bySlug = await insertTestTopic({
      createdById: user.id,
      name: `Slug ${suffix}`,
      slug: shared,
    })
    await insertTestTopic({ createdById: user.id, name: shared, slug: `name-${suffix}` })
    const [resolved] = await resolveTopics([shared])
    expect(resolved?.id).toBe(bySlug)
  })

  it('matches a renamed topic through the slug derived from its former display name', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const renamed = await insertTestTopic({
      createdById: user.id,
      name: `Chase Sapphire Preferred ${suffix}`,
      slug: `chase-sapphire-${suffix}`,
    })

    const [resolved] = await resolveTopics([`Chase Sapphire ${suffix}`])

    expect(resolved?.id).toBe(renamed)
  })

  it('matches an alias through the slug derived from its display name', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topic = await insertTestTopic({
      createdById: user.id,
      name: `Canonical ${suffix}`,
      slug: `canonical-${suffix}`,
    })
    await insertTopicAliasForTest(topic, `chase-sapphire-${suffix}`)

    const [resolved] = await resolveTopics([`Chase Sapphire ${suffix}`])

    expect(resolved?.id).toBe(topic)
  })

  it('follows a merged source slug and an alias to the live topic', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const source = await insertTestTopic({
      createdById: user.id,
      name: `Old ${suffix}`,
      slug: `old-${suffix}`,
    })
    const destination = await insertTestTopic({
      createdById: user.id,
      name: `New ${suffix}`,
      slug: `new-${suffix}`,
    })
    await mergeTopicForTest(source, destination, user.id)
    await insertTopicAliasForTest(destination, `alias-${suffix}`)
    const [merged, aliased] = await resolveTopics([`old-${suffix}`, `alias-${suffix}`])
    expect(merged?.id).toBe(destination)
    expect(aliased?.id).toBe(destination)
  })

  it('treats a deleted topic like an unknown reference', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topic = await insertTestTopic({
      createdById: user.id,
      name: `Gone ${suffix}`,
      slug: `gone-${suffix}`,
    })
    await softDeleteTopic(topic, user.id)
    const [deleted, unknown] = await resolveTopics([`gone-${suffix}`, `missing-${suffix}`])
    expect(deleted).toBeNull()
    expect(unknown).toBeNull()
  })

  it('resolves an RSS feed from its id, trailing dot, port 80, and http or https', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const topic = await insertTestTopic({
      createdById: user.id,
      name: `Feed ${suffix}`,
      slug: `feed-${suffix}`,
    })
    const host = `ref-${suffix}.example.com`
    const url = `https://${host}/feed.xml`
    const feed = await insertTestRssFeed({
      topicId: topic,
      title: `Feed ${suffix}`,
      rssFeedUrl: url,
    })
    const [byId, dotted, port, http] = await resolveRssFeeds([
      feed,
      `https://${host}./feed.xml`,
      `http://${host}:80/feed.xml`,
      `http://${host}/feed.xml`,
    ])
    expect([byId?.id, dotted?.id, port?.id, http?.id]).toEqual([feed, feed, feed, feed])
  })

  it('resolves every reference of one entity type in one statement', async () => {
    const user = await createTestUser()
    const username = createTestUsername()
    const named = await createTestUserDirect({ username })
    const suffix = crypto.randomUUID().slice(0, 8)
    const topic = await insertTestTopic({
      createdById: user.id,
      name: `Count ${suffix}`,
      slug: `count-${suffix}`,
    })
    const post = await insertTestPost({
      title: `Count ${suffix}`,
      slug: `count-post-${suffix}`,
      createdById: user.id,
      markdown: 'count',
    })
    const host = `count-${suffix}.example.com`
    const feed = await insertTestRssFeed({
      topicId: topic,
      title: `Count ${suffix}`,
      rssFeedUrl: `https://${host}/feed.xml`,
    })
    const community = await insertTestCommunity({
      createdById: user.id,
      slug: `count-community-${suffix}`,
    })
    const queries = await captureScopedTestQueries(async () => {
      await resolveTopics([topic, `count-${suffix}`])
      await resolvePosts([post, `count-post-${suffix}`])
      await resolveRssFeeds([feed, `https://${host}/feed.xml`])
      await getCommunitiesByReferenceBatch([community.id, community.slug])
      await getUsersByReferenceBatch([named.id, username])
    })
    for (const comment of [
      'getTopicsByReferenceBatch',
      'getPostsByAnyBatch',
      'getRssFeedsByReferenceBatch',
      'getCommunitiesByReferenceBatch',
      'getUsersByReferenceBatch',
    ]) {
      expect(queries.filter(query => query.text.includes(comment))).toHaveLength(1)
    }
  })

  it('follows a merged topic UUID to its destination in one statement', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const source = await insertTestTopic({
      createdById: user.id,
      name: `Merged ${suffix}`,
      slug: `merged-${suffix}`,
    })
    const destination = await insertTestTopic({
      createdById: user.id,
      name: `Kept ${suffix}`,
      slug: `kept-${suffix}`,
    })
    await mergeTopicForTest(source, destination, user.id)
    const unknownId = crypto.randomUUID()
    const queries = await captureScopedTestQueries(async () => {
      expect(
        await canonicalEntityIds('topic', [
          source,
          destination,
          unknownId,
          `kept-${suffix}`,
          `missing-${suffix}`,
        ]),
      ).toEqual([destination, destination, unknownId, destination, null])
    })
    expect(queries.filter(query => query.text.includes(TOPIC_LOOKUP))).toHaveLength(1)
  })

  it('passes a user UUID through with no lookup', async () => {
    const user = await createTestUser()
    const username = createTestUsername()
    const named = await createTestUserDirect({ username })
    const queries = await captureScopedTestQueries(async () => {
      expect(await canonicalEntityIds('user', [user.id])).toEqual([user.id])
    })
    expect(queries.filter(query => query.text.includes('getUsersByReferenceBatch'))).toHaveLength(0)
    const byName = await captureScopedTestQueries(async () => {
      expect(await canonicalEntityIds('user', [user.id, username])).toEqual([user.id, named.id])
    })
    expect(byName.filter(query => query.text.includes('getUsersByReferenceBatch'))).toHaveLength(1)
  })

  it('looks up each entity type once for a mixed request', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const first = await insertTestTopic({
      createdById: user.id,
      name: `Typed A ${suffix}`,
      slug: `typed-a-${suffix}`,
    })
    const second = await insertTestTopic({
      createdById: user.id,
      name: `Typed B ${suffix}`,
      slug: `typed-b-${suffix}`,
    })
    const post = await insertTestPost({
      title: `Typed ${suffix}`,
      slug: `typed-post-${suffix}`,
      createdById: user.id,
      markdown: 'typed',
    })
    const queries = await captureScopedTestQueries(async () => {
      expect(
        await canonicalEntityIdsByType([
          { entityType: 'topic', reference: `typed-a-${suffix}` },
          { entityType: 'post', reference: `typed-post-${suffix}` },
          { entityType: 'topic', reference: `typed-b-${suffix}` },
        ]),
      ).toEqual([first, post, second])
    })
    expect(queries.filter(query => query.text.includes(TOPIC_LOOKUP))).toHaveLength(1)
    expect(queries.filter(query => query.text.includes('getPostsByAnyBatch'))).toHaveLength(1)
  })

  it('rejects an unknown reference with 404 and a contact identifier with 422', async () => {
    await expect(
      requireEntityIds([{ entityType: 'topic', reference: `missing-${crypto.randomUUID()}` }]),
    ).rejects.toMatchObject({ status: 404, message: 'Topic not found' })
    await expect(
      requireEntityIds([{ entityType: 'user', reference: 'tests+identifier@voucha.ai' }]),
    ).rejects.toMatchObject({ status: 422 })
  })

  it('answers 422 for a value no identifier form of the type accepts', async () => {
    for (const entityType of ['rss_feed_item', 'card']) {
      await expect(
        requireEntityIds([{ entityType, reference: `not-an-id-${crypto.randomUUID()}` }]),
      ).rejects.toMatchObject({ status: 422 })
    }
    await expect(
      requireEntityIds([{ entityType: 'rss_feed', reference: 'not a feed url' }]),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      requireEntityIds([{ entityType: 'post', reference: 'Not A Slug!' }]),
    ).rejects.toMatchObject({ status: 422 })
  })

  it('answers 404 for a well-formed reference that names nothing', async () => {
    await expect(
      requireEntityIds([{ entityType: 'user', reference: `nobody-${crypto.randomUUID()}` }]),
    ).rejects.toMatchObject({ status: 404, message: 'User not found' })
    await expect(
      requireEntityIds([
        { entityType: 'rss_feed', reference: `https://example.com/${crypto.randomUUID()}.xml` },
      ]),
    ).rejects.toMatchObject({ status: 404, message: 'Rss feed not found' })
  })
})
