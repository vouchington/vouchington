import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestPost,
  createTestRssFeedItemWithUrl,
  createTestTopic,
  createTestUser,
  insertEntityRelation,
  insertTestRssFeedDirect,
  insertUserSavedRssFeedItem,
} from '@voucha/test-helpers'
import { mergeTopicIdsForTest } from '@voucha/test-helpers/merge-topics'
import { saveAndRetitlePostInTransaction } from '@voucha/test-helpers/entities/uncommitted-saved-post'
import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { caches } from '@services/entity-cache/caches'
import { updateHostnameElectionVoteStats } from '@services/elections-votes/hostname/vote-stats'
import { upsertHostnameElectionVotes } from '@services/elections-votes/hostname/votes-upsert'
import { deletePost } from '@services/posts/delete'
import { upsertRecentlyViewed } from '@services/recently-viewed'
import { getTopicChildrenPage } from '@services/topics/hierarchy'
import { addUrl } from '@services/urls'
import { getUrlsByIdBatch } from '@services/urls/get-batch'
import { getUrlHostnamesByAnyBatch } from '@services/urls-hostnames/get-batch'
import { getPublicUsersByAnyBatch } from '@services/users/get-public-batch'
import { getUserUsersCollection } from '@services/users/get-user-users-collection'
import { softDeleteLocalRssFeeds } from '../../test-helpers/data-stores/psql/rss-feeds.mts'
import { blockHostname } from '../hostname-blocking/block-hostname.mts'
import { getUserRssFeedsCollection } from './get-rss-feeds-collection.mts'
import { getUserTopicsCollectionPage } from './profile-collections-paginated.mts'
import { getUserRssFeedItemsCollection } from './profile-collections-rss-feed-items.mts'
import {
  getUserHostnamesCollection,
  getUserPostsCollection,
  getUserUrlsCollection,
} from './profile-collections.mts'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

/** Writes block cache refills for a minute. Lift that so a read can warm the entry under test. */
async function allowRefill(cache: { prefix: string }, ...keys: string[]) {
  await caches.users_private
    .getClient()
    .del(keys.map(key => `cache:${cache.prefix}:invalidation:{${key.toLowerCase()}}`))
}

/** Cached rows cross JSON, so compare what a response body would carry. */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

async function countAnnotated(annotation: string, run: () => Promise<unknown>) {
  const queries = await captureScopedTestQueries(run)
  return queries.filter(query => query.text.includes(`/* ${annotation} */`)).length
}

async function addTestUrl() {
  const url = await addUrl(null, `https://cached-${crypto.randomUUID()}.example.com/Page`, {
    content_type: 'text/html',
  })
  if (!url) throw new Error('Failed to create URL fixture')
  return url
}

describe('cached profile collections', () => {
  it('matches the live public users and drops a deleted follower from a warm list', async () => {
    const [owner, staying, suspended, leaving] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    for (const follower of [staying, suspended, leaving])
      await insertEntityRelation('relation__user__follow__user', follower.id, owner.id)
    await suspendUserForTest(suspended.id)
    await allowRefill(caches.users_public, staying.id, suspended.id, leaving.id)

    const read = () => getUserUsersCollection(owner.id, 'followers')
    const first = await settleCacheFills(read)
    const live = await getPublicUsersByAnyBatch(first.results.map(user => user.id))
    expect(first.results.map(user => user.id).toSorted()).toEqual(
      [staying.id, suspended.id, leaving.id].toSorted(),
    )
    expect(asJson(first.results)).toEqual(asJson(live))
    expect(await countAnnotated('getPublicUsersByAnyBatch', read)).toBe(0)

    await deleteUserForTest(leaving, leaving)
    const after = await read()
    expect(after.results.map(user => user.id)).not.toContain(leaving.id)
  })

  it('reads rows only the caller transaction can see', async () => {
    const user = await createTestUser()
    const post = await createTestPost({ user })
    await using query = await beginTransaction()
    await saveAndRetitlePostInTransaction(query, user.id, post.id, 'Uncommitted title')

    const saved = await getUserPostsCollection(user, user.id, 'saved', {}, { query })

    expect(saved.results.map(result => result.title)).toEqual(['Uncommitted title'])
  })

  it('serves the merge destination for a cached topic in collections and hierarchy', async () => {
    const user = await createTestUser({ administrator: true })
    const [parent, source, destination] = await Promise.all([
      createTestTopic({ user }),
      createTestTopic({ user }),
      createTestTopic({ user }),
    ])
    await insertEntityRelation('relation__topic__parent__topic', source.id, parent.id)
    await upsertRecentlyViewed('topic', source.id, null, user.id)
    await allowRefill(caches.topics, source.id)
    const viewed = () => getUserTopicsCollectionPage(user.id, 'viewed')
    const children = () => getTopicChildrenPage(parent.id)
    expect((await settleCacheFills(viewed)).results.map(topic => topic.id)).toEqual([source.id])
    expect((await settleCacheFills(children)).results.map(topic => topic.id)).toEqual([source.id])
    expect(await countAnnotated('getTopicsByAnyBatch', children)).toBe(0)

    await mergeTopicIdsForTest(user, source.id, destination.id)

    expect((await viewed()).results.map(topic => topic.id)).toEqual([destination.id])
    expect((await children()).results.map(topic => topic.id)).not.toContain(source.id)
  })

  it('drops a deleted post from a warm saved list', async () => {
    const user = await createTestUser()
    const post = await createTestPost({ user })
    await insertEntityRelation('relation__user__save__post', user.id, post.id)
    await allowRefill(caches.posts, post.id)
    const read = () => getUserPostsCollection(user, user.id, 'saved')
    expect((await settleCacheFills(read)).results.map(result => result.id)).toEqual([post.id])
    expect(await countAnnotated('getPostsByAnyBatch', read)).toBe(0)

    await deletePost(user, post)
    expect((await read()).results).toEqual([])
  })

  it('serves current hostname policy and votes for cached URLs and hostnames', async () => {
    const user = await createTestUser()
    const url = await addTestUrl()
    const hostnameId = url.hostname.id
    await insertEntityRelation('relation__user__save__url', user.id, url.id)
    await insertEntityRelation('relation__user__block__url_hostname', user.id, hostnameId)
    // URL keys are hashed, so clear their markers by the cache's own key function.
    await allowRefill(caches.urls, createHash('sha256').update(url.id).digest('hex'))
    await allowRefill(caches.url_hostnames, hostnameId)
    const urls = () => getUserUrlsCollection(user.id, 'saved')
    const hostnames = () => getUserHostnamesCollection(user.id, 'blocked')

    expect(asJson((await settleCacheFills(urls)).results)).toEqual(
      asJson(await getUrlsByIdBatch([url.id])),
    )
    expect(asJson((await settleCacheFills(hostnames)).results)).toEqual(
      asJson(await getUrlHostnamesByAnyBatch([hostnameId])),
    )
    expect(await countAnnotated('getUrlsByIdBatch', urls)).toBe(0)
    expect(await countAnnotated('getUrlHostnamesByAnyBatch', hostnames)).toBe(0)

    await upsertHostnameElectionVotes(user.id, [{ entityId: hostnameId, score: 1 }])
    await updateHostnameElectionVoteStats(hostnameId)
    expect((await hostnames()).results[0]?.votes_count_up).toBe(1)
    expect((await urls()).results[0]?.hostname).toMatchObject({ votes_count_up: 1 })

    await blockHostname(user.id, hostnameId)
    expect((await hostnames()).results[0]?.is_blocked).toBe(true)
    expect((await urls()).results[0]?.hostname.is_blocked).toBe(true)
  })

  it('hides a deleted feed and its items from warm feed and item lists', async () => {
    const user = await createTestUser()
    const feed = await insertTestRssFeedDirect({ title: `cached-${crypto.randomUUID()}` })
    const { id: itemId } = await createTestRssFeedItemWithUrl(feed.id)
    await insertUserSavedRssFeedItem(user.id, itemId)
    await upsertRecentlyViewed('rss_feed', feed.id, null, user.id)
    await allowRefill(caches.rss_feeds, feed.id)
    await allowRefill(caches.rss_feed_items, itemId)
    const viewed = () => getUserRssFeedsCollection(user.id, 'viewed')
    const viewedByType = () => getUserRssFeedsCollection(user.id, 'viewed', { feedType: 'article' })
    const saved = () => getUserRssFeedItemsCollection(user.id, 'saved')
    expect((await settleCacheFills(viewed)).results.map(result => result.id)).toEqual([feed.id])
    expect((await viewedByType()).results.map(result => result.id)).toEqual([feed.id])
    expect((await settleCacheFills(saved)).results.map(result => result.id)).toEqual([itemId])
    expect(await countAnnotated('getRssFeedsByIdBatch', viewedByType)).toBe(0)
    expect(await countAnnotated('getRssFeedItemsByIdBatch', saved)).toBe(0)

    await softDeleteLocalRssFeeds([feed.id])

    expect((await viewed()).results).toEqual([])
    expect((await viewedByType()).results).toEqual([])
    expect((await saved()).results).toEqual([])
  })
})
