import { caches } from '@services/entity-cache/caches'
import { readPostCacheRowForTest } from '@voucha/test-helpers/entities/post-cache-row'
import { refresh } from '../../entity-fetch/refresh.mts'
import { background } from '@queues/background/queues'
import { NOTIFICATIONS_RECONCILE_POST_JOB } from '@queues/background/enqueues/notifications-jobs'
import { rssFeedMaintenance } from '@queues/rss-feed-maintenance/queues'
import type { PrivateUser } from '@services/users/types'
import {
  createActivePostTopicAliasRelationForTest,
  createRandomString,
  createTestPost,
  createTestUser,
  createTopHashtagPostSourceForTest,
  insertTestTopic,
  softDeleteTopic,
} from '@voucha/test-helpers'
import { captureAddedPublicationEffectsForScope } from '@voucha/test-helpers/publication-effect-jobs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import {
  createTopicAliases,
  createUnlinkedTopicAlias,
  linkTopicAlias,
  unlinkTopicAlias,
} from '../aliases.mts'
import { getTopicByAny } from '../get.mts'
import { mergeTopicsForTest as mergeTopicAliases } from '@voucha/test-helpers/merge-topics'
import { getTopicAliasRecordByValue } from '../get-topic-aliases.mts'
import { updateTopic } from '../update.mts'
import { topicsWorkConfig } from '../work-limits.mts'

describe('topic alias post-cache invalidation', () => {
  it('invalidates posts when an unlinked alias is linked and unlinked again', async () => {
    const suffix = Math.random().toString(36).slice(2, 12)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Cache link topic ${suffix}`,
      slug: `cache-link-topic-${suffix}`,
      createdById: user.id,
    })
    const alias = await createUnlinkedTopicAlias(`cache-link-${suffix}`)
    const postIds = await createCachedAliasPosts(alias.id, user, suffix)
    await refresh.topic_metrics(topicId)
    expect(await caches.topic_metrics.get(topicId)).not.toBeNull()

    await linkTopicAlias(topicId, alias.id)
    await expectPostCachesInvalidated(postIds)
    expect(await caches.topic_metrics.get(topicId)).toBeNull()

    await cachePosts(postIds)
    await refresh.topic_metrics(topicId)
    expect(await caches.topic_metrics.get(topicId)).not.toBeNull()
    await unlinkTopicAlias(alias.id)
    await Promise.all(postIds.map(async id => expect(await caches.posts.get(id)).not.toBeNull()))
    expect(await caches.topic_metrics.get(topicId)).toBeNull()
  })

  it('invalidates posts when a deleted topic alias is reassigned', async () => {
    const suffix = Math.random().toString(36).slice(2, 12)
    const user = await createTestUser({ administrator: true })
    const sourceTopicId = await insertTestTopic({
      name: `Cache source topic ${suffix}`,
      slug: `cache-source-topic-${suffix}`,
      createdById: user.id,
    })
    const destinationTopicId = await insertTestTopic({
      name: `Cache destination topic ${suffix}`,
      slug: `cache-destination-topic-${suffix}`,
      createdById: user.id,
    })
    const [alias] = await createTopicAliases(sourceTopicId, `cache-reassign-${suffix}`)
    const postIds = await createCachedAliasPosts(alias!.id, user, suffix)

    await softDeleteTopic(sourceTopicId, user.id)
    await linkTopicAlias(destinationTopicId, alias!.id)

    await expectPostCachesInvalidated(postIds)
  })

  it('admits an alias-scoped publication effect when a topic merge moves the alias', async () => {
    const suffix = Math.random().toString(36).slice(2, 12)
    const user = await createTestUser({ administrator: true })
    const sourceTopicId = await insertTestTopic({
      name: `Merge cache source ${suffix}`,
      slug: `merge-cache-source-${suffix}`,
      createdById: user.id,
    })
    const destinationTopicId = await insertTestTopic({
      name: `Merge cache destination ${suffix}`,
      slug: `merge-cache-destination-${suffix}`,
      createdById: user.id,
    })
    const [alias] = await createTopicAliases(sourceTopicId, `cache-merge-${suffix}`)
    const sourceTopic = await getTopicByAny(sourceTopicId)
    const destinationTopic = await getTopicByAny(destinationTopicId)

    const jobs = await captureAddedPublicationEffectsForScope(alias!.id, () =>
      mergeTopicAliases(user, sourceTopic!, destinationTopic!),
    )

    expect(jobs.map(job => job.scope)).toEqual([{ type: 'topic_alias', id: alias!.id }])
  })

  it('invalidates posts when a topic slug claims an unlinked alias', async () => {
    const suffix = Math.random().toString(36).slice(2, 12)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Cache update topic ${suffix}`,
      slug: `cache-update-topic-${suffix}`,
      createdById: user.id,
    })
    const alias = await createUnlinkedTopicAlias(`cache-update-${suffix}`)
    const postIds = await createCachedAliasPosts(alias.id, user, suffix)
    const topic = await getTopicByAny(topicId)

    await updateTopic(user, topic!, { slug: alias.alias })

    await expectPostCachesInvalidated(postIds)
  })

  it('reconciles post notifications when an alias ownership changes', async () => {
    const suffix = Math.random().toString(36).slice(2, 12)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Notification link topic ${suffix}`,
      slug: `notification-link-topic-${suffix}`,
      createdById: user.id,
    })
    const alias = await createUnlinkedTopicAlias(`notification-link-${suffix}`)
    const postIds = await createCachedAliasPosts(alias.id, user, suffix)

    await linkTopicAlias(topicId, alias.id)

    await expectPostNotificationReconciliationEnqueued(postIds)
  })

  it('retains a linked alias when its post-notification admission fails once', async () => {
    const suffix = createRandomString(12)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Notification failure topic ${suffix}`,
      slug: `notification-failure-${suffix}`,
      createdById: user.id,
    })
    const alias = await createUnlinkedTopicAlias(`notification-failure-alias-${suffix}`)
    const postId = (await createCachedAliasPosts(alias.id, user, suffix, 1))[0]!
    const failure = new Error(`Owned notification admission failure ${suffix}`)
    const originalAddBulk = background.addBulk
    const addSpy = vi.spyOn(background, 'addBulk').mockImplementation(jobs => {
      if (
        jobs.some(
          job =>
            job.name === NOTIFICATIONS_RECONCILE_POST_JOB.name &&
            typeof job.data === 'object' &&
            job.data !== null &&
            'postId' in job.data &&
            job.data.postId === postId,
        )
      )
        return Promise.reject(failure)
      return originalAddBulk.call(background, jobs)
    })

    try {
      await expect(linkTopicAlias(topicId, alias.id)).resolves.toMatchObject({ topic_id: topicId })
      await expect(getTopicAliasRecordByValue(topicId, alias.alias)).resolves.toMatchObject({
        id: alias.id,
        topic_id: topicId,
      })
      await expectPostCachesInvalidated([postId])
      expect(
        sentryCaptureExceptionMock.mock.calls.filter(([error]) => error === failure),
      ).toHaveLength(1)
    } finally {
      addSpy.mockRestore()
    }
  })

  it('invalidates a relation-only alias member post that has no source row', async () => {
    const suffix = createRandomString(12)
    const user = await createTestUser({ administrator: true })
    const topicId = await insertTestTopic({
      name: `Relation cache topic ${suffix}`,
      slug: `relation-cache-topic-${suffix}`,
      createdById: user.id,
    })
    const alias = await createUnlinkedTopicAlias(`relation-cache-${suffix}`)
    const post = await createTestPost({ user, title: `Relation cache post ${suffix}` })
    await createActivePostTopicAliasRelationForTest({
      postId: post.id,
      topicAliasId: alias.id,
      userId: user.id,
    })
    await cachePosts([post.id])

    await linkTopicAlias(topicId, alias.id)

    await expectPostCachesInvalidated([post.id])
  })

  it('persists a cursor continuation after invalidating the first bounded alias-post page', async () => {
    const restoreConfig = overrideDynamicConfigFieldsForTest(topicsWorkConfig, {
      alias_post_invalidation_batch_size: 3,
    })
    onTestFinished(restoreConfig)

    try {
      const suffix = Math.random().toString(36).slice(2, 12)
      const user = await createTestUser({ administrator: true })
      const topicId = await insertTestTopic({
        name: `Bounded cache topic ${suffix}`,
        slug: `bounded-cache-topic-${suffix}`,
        createdById: user.id,
      })
      const alias = await createUnlinkedTopicAlias(`bounded-cache-${suffix}`)
      const postIds = await createCachedAliasPosts(alias.id, user, suffix, 4)
      const sortedPostIds = postIds.toSorted()
      const firstPostId = sortedPostIds[0]!
      const secondPostId = sortedPostIds[1]!
      const thirdPostId = sortedPostIds[2]!
      const fourthPostId = sortedPostIds[3]!

      await linkTopicAlias(topicId, alias.id)

      const cacheValues = await Promise.all(postIds.map(postId => caches.posts.get(postId)))
      const invalidatedPostIds = postIds.filter((_, i) => cacheValues[i] === null).toSorted()
      const stillCachedPostIds = postIds.filter((_, i) => cacheValues[i] !== null).toSorted()
      expect(invalidatedPostIds).toEqual([firstPostId, secondPostId, thirdPostId])
      expect(stillCachedPostIds).toEqual([fourthPostId])

      // Prioritized jobs are not in `getJobs('waiting')` until a worker promotes them.
      const continuation = (
        await rssFeedMaintenance.searchJobs({ name: 'processInvalidatePostsForTopicAliases' })
      ).find(job => (job.data as { topicAliasIds?: string[] }).topicAliasIds?.includes(alias.id))
      expect(continuation?.data).toEqual({
        cursor: { topicAliasId: alias.id, afterPostId: thirdPostId },
        topicAliasIds: [alias.id],
        changeId: expect.any(String),
      })
      const { changeId } = continuation!.data as { changeId: string }
      await expectPostNotificationReconciliationEnqueued(invalidatedPostIds, changeId)
    } finally {
      restoreConfig()
    }
  })
})

async function createCachedAliasPosts(
  aliasId: string,
  user: PrivateUser,
  suffix: string,
  count = 2,
): Promise<string[]> {
  const posts = await Promise.all(
    Array.from({ length: count }, (_, index) =>
      createTestPost({ user, title: `Cache alias post ${index} ${suffix}` }),
    ),
  )
  await Promise.all(
    posts.map(post =>
      createTopHashtagPostSourceForTest({
        postId: post.id,
        topicAliasId: aliasId,
        userId: user.id,
        authoredToken: `#cache-${suffix}`,
      }),
    ),
  )
  const postIds = posts.map(post => post.id)
  await cachePosts(postIds)
  return postIds
}

async function cachePosts(postIds: string[]): Promise<void> {
  const rows = await Promise.all(postIds.map(postId => readPostCacheRowForTest(postId)))
  await Promise.all(postIds.map((postId, index) => caches.posts.set(postId, rows[index])))
  await Promise.all(
    postIds.map(async postId => expect(await caches.posts.get(postId)).not.toBeNull()),
  )
}

async function expectPostCachesInvalidated(postIds: string[]): Promise<void> {
  const cached = await Promise.all(postIds.map(postId => caches.posts.get(postId)))
  expect(cached.every(value => value === null)).toBe(true)
}

// The reconciliation job is prioritized, which `getJobs('waiting')` excludes until a worker
// promotes it, so search every state by name and post id.
async function expectPostNotificationReconciliationEnqueued(postIds: string[], changeId?: string) {
  const found = await Promise.all(
    postIds.map(postId =>
      background.searchJobs({
        name: 'notifications.processReconcilePostNotifications',
        data: { postId, ...(changeId ? { changeId } : {}) },
      }),
    ),
  )
  expect(found.every(jobs => jobs.length > 0)).toBe(true)
}
