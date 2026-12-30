import { createHash, randomUUID } from 'node:crypto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import {
  addCategoryToRssFeedItem,
  createTestTopic,
  createTestUrlWithHostname,
  createTestUserDirect,
  getEntityRelation,
  getPostClearanceStatus,
  insertTestUrlDirect,
  insertTestRssFeedItem,
  insertTestStory,
  readAllQueueJobs,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
import { background } from '@queues/background/queues'
import { ai_agents } from '@queues/ai-agents/queues'
import * as notificationReconcile from '@services/entity-relations/notification-reconcile'
import { backgroundQueue } from '../../../test-helpers/shared-background-queue.mts'
import * as cacheInvalidation from '../cache-invalidation.mts'
import {
  createEntityRelationElectionTarget,
  getEntityRelationElectionVote,
  updateEntityRelationElectionVoteStatsFromPrimary,
} from '@services/elections-votes/entity-relation'
import { getSystemUserByUsername, upsertSystemUser } from '@services/users/system-users'
import { getPrivateUserByAny } from '@services/users'
import { prepareStoryPost } from '../story-posts.mts'
import { processOwnedStoryProjectionPage } from '../../../test-helpers/services/stories/story-post-related-url-projection.mts'
import type { PrivateUser } from '@services/users/types'

function sha256(data: unknown): Buffer {
  return createHash('sha256').update(JSON.stringify(data)).digest()
}

describe('story post projection', () => {
  let feedId: string
  let testUser: PrivateUser

  beforeAll(async () => {
    await upsertSystemUser('story-teller')
    const feedHostname = `story-projection-${randomUUID()}.example.test`
    feedId = (
      await createTestRssFeed({
        topicHostname: feedHostname,
        rssFeedUrl: `https://${feedHostname}/feed.xml`,
      })
    ).id
    testUser = await createTestUserDirect()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('commits positive relation votes and queue effects after its projection transaction', async () => {
    const story = await insertTestStory({ title: 'Projection side effects' })
    const [firstUrlId, secondUrlId] = await Promise.all([
      createStoryProjectionUrl(),
      createStoryProjectionUrl(),
    ])
    const topic = await createTestTopic({ name: `Story projection topic ${randomUUID()}` })
    const itemIds = await Promise.all(
      [firstUrlId, secondUrlId].map(async (itemUrlId, index) => {
        const random = Math.random().toString(36).slice(2, 10)
        const itemData = {
          title: `Side effect item ${random}`,
          link: `https://example.com/${random}`,
        }
        const itemId = await insertTestRssFeedItem({
          rssFeedId: feedId,
          urlId: itemUrlId,
          guid: `story-effects-${index}-${random}`,
          itemData,
          contentSha256: sha256(itemData),
        })
        await setTestItemStoryId(itemId, story.id)
        return itemId
      }),
    )
    await addCategoryToRssFeedItem(itemIds[0]!, topic.id)

    const prepared = await prepareStoryPost(story.id, testUser)
    await prepared.finalize()
    const result = prepared.response
    await drainStoryPostRelatedUrlProjection(result.post.id)
    const [relation] = (await getEntityRelation(
      'relation__post__category__topic',
      result.post.id,
      topic.id,
    )) as Array<{ id: string }>
    expect(relation).toBeDefined()
    const storyTeller = await getSystemUserByUsername('story-teller')
    expect(storyTeller).toBeDefined()
    await expect(
      getEntityRelationElectionVote(storyTeller!.id, relation!.id),
    ).resolves.toMatchObject({ choice: 'confirm' })
    // The seeded @story-teller is an ai_agent: the platform-account trust-signal restriction is
    // enforced at HTTP guards only, so this service-level relation vote persists.
    await expect(getPrivateUserByAny(storyTeller!.id)).resolves.toMatchObject({
      account_type: 'ai_agent',
    })
    await updateEntityRelationElectionVoteStatsFromPrimary(
      createEntityRelationElectionTarget(relation!.id, 'relation__post__category__topic'),
    )
    const [updatedRelation] = (await getEntityRelation(
      'relation__post__category__topic',
      result.post.id,
      topic.id,
    )) as Array<{ votes_score_net: number }>
    expect(updatedRelation!.votes_score_net).toBeGreaterThan(0)
    await expect(getPostClearanceStatus(result.post.id)).resolves.toBe('approved')
    expect(await hasCrawlUrlJob(firstUrlId)).toBe(true)
    await expect(hasPostNotificationJob(result.post.id)).resolves.toBe(true)
    await expect(hasEntityRelationVoteStatsJob(relation!.id)).resolves.toBe(false)
  })

  it('returns the public result and continues post-commit delivery when relation dispatch fails', async () => {
    const story = await insertTestStory({ title: 'Projection delivery failure' })
    const urlIds = await Promise.all([createTestUrlWithHostname(), createTestUrlWithHostname()])
    await Promise.all(
      urlIds.map(async (urlId, index) => {
        const random = Math.random().toString(36).slice(2, 10)
        const itemData = { title: `Failure item ${random}`, link: `https://example.com/${random}` }
        const itemId = await insertTestRssFeedItem({
          rssFeedId: feedId,
          urlId,
          guid: `story-delivery-failure-${index}-${random}`,
          itemData,
          contentSha256: sha256(itemData),
        })
        await setTestItemStoryId(itemId, story.id)
      }),
    )
    const order: string[] = []
    const admissions: Promise<unknown>[] = []
    const invalidateStories = cacheInvalidation.invalidateStories
    const invalidateSpy = vi
      .spyOn(cacheInvalidation, 'invalidateStories')
      .mockImplementation(storyId => {
        // The in-process worker also invalidates after the created job; only delivery's call precedes the enqueues.
        if (!order.includes('invalidate')) order.push('invalidate')
        return invalidateStories(storyId)
      })
    const backgroundAdd = backgroundQueue.add
    vi.spyOn(backgroundQueue, 'add').mockImplementation(
      (...args: Parameters<typeof backgroundAdd>) => {
        if (args[0] === 'entity-listeners.processPostCreated' && !order.includes('created')) {
          order.push('created')
        }
        const admission = Reflect.apply(backgroundAdd, backgroundQueue, args)
        admissions.push(admission)
        return admission
      },
    )
    const agentAdd = ai_agents.add
    vi.spyOn(ai_agents, 'add').mockImplementation((...args: Parameters<typeof agentAdd>) => {
      if (!order.includes('agent')) order.push('agent')
      const admission = Reflect.apply(agentAdd, ai_agents, args)
      admissions.push(admission)
      return admission
    })

    const prepared = await prepareStoryPost(story.id, testUser)
    const dispatchError = new Error('relation dispatch failed')
    const enqueue = notificationReconcile.enqueueNotificationReconcileForRelations
    // Unrelated upserts can fire and forget this helper. Reject only the category
    // batch owned by this post, even when several posts have empty batches.
    vi.spyOn(notificationReconcile, 'enqueueNotificationReconcileForRelations').mockImplementation(
      (relation, rows) => {
        if (rows === prepared.created.categoryTopicRelations) return Promise.reject(dispatchError)
        return enqueue(relation, rows)
      },
    )
    await prepared.finalize()
    const result = prepared.response
    await Promise.all(admissions)

    expect(Object.keys(result).toSorted()).toEqual(['post', 'postStory', 'story'])
    expect(
      sentryCaptureExceptionMock.mock.calls.filter(([captured]) => captured === dispatchError),
    ).toHaveLength(1)
    expect(invalidateSpy).toHaveBeenNthCalledWith(1, story.id)
    expect(order).toEqual(['invalidate', 'created', 'agent'])
    await expect(
      backgroundQueue.searchJobs({
        name: 'entity-listeners.processPostCreated',
        data: { id: result.post.id },
      }),
    ).resolves.toHaveLength(1)
    await expect(
      ai_agents.searchJobs({ name: 'story-post', data: { post_id: result.post.id } }),
    ).resolves.toHaveLength(1)
  })
})

async function hasCrawlUrlJob(urlId: string): Promise<boolean> {
  const jobs = await readAllQueueJobs(crawlUrls)
  return jobs.some(job => (job.data as { url_id?: string }).url_id === urlId)
}

async function hasPostNotificationJob(postId: string): Promise<boolean> {
  // No `state` key: a `priority > 0` notification is `prioritized`, not `waiting`, until a worker
  // promotes it, so a `'waiting'` filter misses it.
  const jobs = await background.searchJobs({
    name: 'notifications.processReconcilePostNotifications',
    data: { postId },
  })
  return jobs.length > 0
}

async function hasEntityRelationVoteStatsJob(relationId: string): Promise<boolean> {
  // No `state` key: `elections` always has a worker attached, so a `'waiting'` filter goes
  // deterministically empty once the worker drains the job to a terminal state. The shim skips the
  // state filter entirely when it is omitted (glide-mq testing.js searchJobs), so this still narrows
  // by name + data and just stops caring which state the match is in.
  const jobs = await background.searchJobs({
    name: 'vote-aggregation.processUpdateElectionVoteStats',
    data: {
      electionId: relationId,
      relationTable: 'relation__post__category__topic',
    },
  })
  return jobs.length > 0
}

async function createStoryProjectionUrl(): Promise<string> {
  const url = await insertTestUrlDirect(
    null,
    `https://story-projection-url-${randomUUID()}.example.test/path`,
  )
  if (!url) throw new Error('Expected a public story projection URL')
  return url.id
}

async function drainStoryPostRelatedUrlProjection(postId: string): Promise<void> {
  for (let page = 0; page < 10_000; page += 1) {
    const result = await processOwnedStoryProjectionPage(postId)
    if (!result.continue) return
  }
  throw new Error('story post related URL projection did not drain')
}
