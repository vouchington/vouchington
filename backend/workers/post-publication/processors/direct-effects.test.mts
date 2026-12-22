import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityPostReview,
  insertTestPost,
  insertTestRssFeedDirect,
  safeUsername,
  softDeleteUser,
} from '@voucha/test-helpers'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { fillValkeyCache } from '@voucha/test-helpers/valkey-cache-fill'
import { getCommunityMetricsCached } from '@services/communities/metrics-cached'
import { backgroundQueue as postPublicationQueue } from '@voucha/test-helpers/shared-background-queue'
import { SITEMAPS_POST_DAY_JOB } from '@queues/background/enqueues/sitemaps-jobs'
import { caches } from '@services/entity-cache/caches'
import { hashCapturedPublicationKeys } from '@services/post-publication/captured-keys'
import { listLivePublicationPosts } from '@services/post-publication/live-publication-posts'
import type {
  PostPublicationEffectsJobData,
  PublicationCapturedKey,
} from '@voucha/types/post-publication'
import { processApplyPostPublicationEffects } from './direct-effects.mts'
import { upsertRssFeedItems } from '../../../services/rss-feed-items/upsert.mts'

function capturedJob(
  postId: string,
  keys: PublicationCapturedKey[],
): PostPublicationEffectsJobData {
  return {
    changeId: randomUUID(),
    postId,
    scope: { type: 'post', id: postId },
    reason: 'post_author_changed',
    keys,
    keyHash: hashCapturedPublicationKeys(keys),
    chunkIndex: 0,
    scopeStart: true,
    scopeTopicKeysCaptured: false,
    keyOffset: 0,
  }
}

describe('direct post publication effects', () => {
  it('enqueues both captured old and current post-type/day sitemap targets', async () => {
    const author = await createTestUser()
    const postId = await insertTestPost({
      title: `Sitemap changes ${randomUUID()}`,
      slug: `sitemap-changes-${randomUUID()}`,
      createdById: author.id,
      markdown: 'Live review for sitemap effects.',
      postType: 'review',
    })
    const oldTarget = { postType: 'discussion', day: '2025-01-01' } as const
    const currentDay = (await listLivePublicationPosts([postId]))[0]?.sitemap_day
    if (!currentDay) throw new Error('Expected current sitemap day')
    const admitted: Array<{ id: string; data: unknown }> = []
    const onAdded = (job: { id: string; name: string; data: unknown }) => {
      if (job.name !== SITEMAPS_POST_DAY_JOB.name) return
      const target = job.data as { postType?: string; day?: string }
      if (
        (target.postType === oldTarget.postType && target.day === oldTarget.day) ||
        (target.postType === 'review' && target.day === currentDay)
      )
        admitted.push(job)
    }
    postPublicationQueue.on('added', onAdded)
    try {
      await processApplyPostPublicationEffects(
        capturedJob(postId, [
          { kind: 'impact_post', uuidValue: postId },
          { kind: 'sitemap_target', ...oldTarget },
        ]),
      )
      expect(admitted.map(job => job.data)).toEqual(
        expect.arrayContaining([oldTarget, { postType: 'review', day: currentDay }]),
      )
    } finally {
      postPublicationQueue.off('added', onAdded)
      await Promise.all(
        admitted.map(async job => (await postPublicationQueue.getJob(job.id))?.remove()),
      )
    }
  })

  it('processes captured old names and slugs together with the live author and post slug', async () => {
    const author = await createTestUser()
    if (!author.username) throw new Error('Test author needs a username')
    const suffix = randomUUID()
    const community = await insertTestCommunity({
      createdById: author.id,
      slug: `direct-effects-community-${suffix}`,
    })
    const currentSlug = `direct-effects-post-${suffix}`
    const postId = await insertTestPost({
      title: `Direct effects ${suffix}`,
      slug: currentSlug,
      createdById: author.id,
      communityId: community.id,
      markdown: 'Live post for old and current publication keys.',
    })
    const oldUsername = safeUsername('prior-publication-author')
    const oldCommunitySlug = `prior-publication-community-${suffix}`
    const oldPostSlug = `prior-publication-post-${suffix}`
    const oldTopicAlias = `prior-publication-topic-${suffix}`
    const keys: PublicationCapturedKey[] = [
      { kind: 'impact_post', uuidValue: postId },
      { kind: 'identity_author_username', textValue: oldUsername },
      { kind: 'identity_community_slug', textValue: oldCommunitySlug },
      { kind: 'identity_post_slug', textValue: oldPostSlug },
      { kind: 'identity_topic_alias', textValue: oldTopicAlias },
    ]
    const job = capturedJob(postId, keys)

    await expect(processApplyPostPublicationEffects(job)).resolves.toEqual({ affectedPosts: 1 })

    // Current post slugs are read in a separate bounded continuation.
    await expect(
      processApplyPostPublicationEffects({
        ...job,
        keys: [],
        continuation: {
          kind: 'post_slugs',
          subjectIds: [postId],
          subjectIndex: 0,
          after: null,
        },
      }),
    ).resolves.toEqual({ affectedPosts: 0 })
  })

  it('discovers and invalidates a surviving RSS item after a feed scoped change commits', async () => {
    const feed = await insertTestRssFeedDirect({})
    const [item] = await upsertRssFeedItems(feed.id, [
      {
        guid: `live-effect-${randomUUID()}`,
        link: `https://example.com/live-effect-${randomUUID()}`,
        title: 'Surviving RSS item',
      },
    ])
    if (!item) throw new Error('Expected source item')
    await caches.rss_feed_items.set(item.id, 'stale item')
    expect(await caches.rss_feed_items.get(item.id)).toBe('stale item')
    const base = capturedJob(feed.id, [])
    await expect(
      processApplyPostPublicationEffects({
        ...base,
        postId: null,
        scope: { type: 'rss_feed', id: feed.id },
        continuation: {
          kind: 'rss_feed_items',
          subjectIds: [feed.id],
          subjectIndex: 0,
          after: null,
        },
      }),
    ).resolves.toEqual({ affectedPosts: 0 })
    expect(await caches.rss_feed_items.get(item.id)).toBeNull()
  })

  it('evicts a community the capture could not name, from the live post', async () => {
    const author = await createTestUser()
    const community = await insertTestCommunity({ createdById: author.id })
    const postId = await insertTestPost({
      title: `Effects metrics ${randomUUID()}`,
      slug: `effects-metrics-${randomUUID()}`,
      markdown: 'Counted until its author is gone.',
      createdById: author.id,
      communityId: community.id,
    })
    await insertTestCommunityPostReview({ communityId: community.id, postId })
    const postCount = async () => (await getCommunityMetricsCached(community.id))!.post_count
    await fillValkeyCache(caches.community_metrics, community.id, postCount)
    expect(await postCount()).toBe(1)
    await softDeleteUser(author.id)
    expect(await captureScopedTestQueries(postCount)).toEqual([])

    const keys = [{ kind: 'impact_post' as const, uuidValue: postId }]
    await processApplyPostPublicationEffects({
      changeId: randomUUID(),
      postId,
      scope: { type: 'post', id: postId },
      reason: 'post_author_changed',
      keys,
      keyHash: hashCapturedPublicationKeys(keys),
      chunkIndex: 0,
      scopeStart: true,
      scopeTopicKeysCaptured: false,
      keyOffset: 0,
    })

    expect(await postCount()).toBe(0)
  })
})
