import { describe, expect, it, onTestFinished } from 'vitest'
import { approveTestPost, createTestPost, createTestUser } from '@voucha/test-helpers'
import { readPostCacheRowForTest } from '@voucha/test-helpers/entities/post-cache-row'
import { caches } from '@services/entity-cache/caches'
import searchPostsTool from '../search-posts.mts'

describe('search-posts with a post already in the post cache', () => {
  // `read_posts` without a query lists the newest visible posts in the shared database, so it reads
  // whatever any test left in the post cache. A cache entry that is not a `Post` (for example
  // `{ stale: true }`) made `post.title` undefined and `sanitizePromptInjection` throw.
  it('returns the title of a post whose cache entry a test planted', async () => {
    const user = await createTestUser()
    const post = await createTestPost({ user, title: 'Cached entry title' })
    await approveTestPost(post.id)
    onTestFinished(async () => {
      await caches.posts.delete(post.id)
    })
    // Plant the real row: never write a non-`Post` value to `caches.posts`.
    await caches.posts.set(post.id, await readPostCacheRowForTest(post.id))

    const result = await searchPostsTool.function(user)({ sort: 'new', limit: 25 })

    if (!result.success) throw new Error(result.error)
    expect(result.results).toContainEqual(
      expect.objectContaining({ id: post.id, title: 'Cached entry title' }),
    )
    for (const row of result.results) expect(typeof row.title).toBe('string')
  })
})
