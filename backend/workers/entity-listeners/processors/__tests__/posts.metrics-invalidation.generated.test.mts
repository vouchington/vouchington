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
    const parentPostId = await insertTestPost({
      title: 'Parent Post',
      slug: `parent-post-${Date.now()}`,
      createdById: user.id,
      markdown: 'Parent post content',
    })
    const initialMetrics = await getPostMetricsByAnyCached(parentPostId)
    expect(initialMetrics!.count.children).toBe(0)

    let cachedValue = await caches.post_metrics.get(parentPostId)
    expect(cachedValue).toBeDefined()

    const commentId = await insertTestPost({
      title: '',
      slug: `comment-${Date.now()}`,
      createdById: user.id,
      markdown: 'This is a comment',
      postType: 'comment',
      rootId: parentPostId,
      parentId: parentPostId,
    })
    await processPostCreated({ id: commentId })

    cachedValue = await caches.post_metrics.get(parentPostId)
    expect(cachedValue).toBeDefined()
    expect((cachedValue as any).count.children).toBe(1)
  })
})
