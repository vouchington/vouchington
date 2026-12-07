import { it, expect, beforeAll, describe } from 'vitest'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { getPostMetricsByAnyCached } from '@services/entity-fetch'
import { processPostCreated } from '../posts.mts'
import { caches } from '@services/entity-cache/caches'
import type { PrivateUser } from '@services/users/types'

describe('posts.metrics-invalidation.generated', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })
  it('post_metrics cache is invalidated when a comment is created', async () => {
    // Create a parent post
    const parentPostId = await insertTestPost({
      title: 'Parent Post',
      slug: `parent-post-${Date.now()}`,
      createdById: user.id,
      markdown: 'Parent post content',
    })
    // Prime the cache by fetching metrics
    const initialMetrics = await getPostMetricsByAnyCached(parentPostId)
    expect(initialMetrics!.count.children).toBe(0)

    // Verify the cache was populated
    let cachedValue = await caches.post_metrics.get(parentPostId)
    expect(cachedValue).toBeDefined()

    // Create a comment (post with root_post_id)
    const commentId = await insertTestPost({
      title: '',
      slug: `comment-${Date.now()}`,
      createdById: user.id,
      markdown: 'This is a comment',
      postType: 'comment',
      rootId: parentPostId,
      parentId: parentPostId,
    })
    // Trigger the listener
    await processPostCreated({ id: commentId })

    // Verify the cache was refreshed
    cachedValue = await caches.post_metrics.get(parentPostId)
    expect(cachedValue).toBeDefined()
    expect((cachedValue as any).count.children).toBe(1)
  })
})
