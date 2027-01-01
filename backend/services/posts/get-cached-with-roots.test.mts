import { describe, expect, it, onTestFinished } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { createRequestQueryProfile } from '@voucha/test-helpers/query-profiles'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { caches } from '@services/entity-cache/caches'
import { getPostsByAnyBatch } from '@services/posts/get-batch'
import { updatePost } from '@services/posts/update'
import { getPostsWithRootsByAnyCached } from './get-cached-with-roots.mts'
import type { Post } from './types.mts'
import { valkeyEvents } from 'valkyries'

function observePostCacheCalls() {
  let count = 0
  const onCall = (event: { cacheName: string }) => {
    if (event.cacheName === caches.posts.prefix) count += 1
  }
  valkeyEvents.on('cache:call', onCall)
  const close = () => {
    valkeyEvents.off('cache:call', onCall)
  }
  onTestFinished(close)
  return { count: () => count, close }
}

function observePostCacheEvent(eventName: 'cache:set' | 'cache:set-skipped', key: string) {
  const seen = Promise.withResolvers<void>()
  const onEvent = (event: { cacheName: string; keys: string[] }) => {
    if (event.cacheName === caches.posts.prefix && event.keys.includes(key)) seen.resolve()
  }
  valkeyEvents.on(eventName, onEvent)
  const close = () => {
    valkeyEvents.off(eventName, onEvent)
  }
  onTestFinished(close)
  return { promise: seen.promise, close }
}

describe('getPostsWithRootsByAnyCached', () => {
  it('fences a prefetched root invalidated before a later cache fill begins', async () => {
    const user = await createTestUser({ administrator: true })
    const rootId = await insertTestPost({
      createdById: user.id,
      title: 'Before invalidation',
      slug: `fenced-root-${randomUUID()}`,
      markdown: 'Root content',
    })
    const commentId = await insertTestPost({
      createdById: user.id,
      postType: 'comment',
      rootId,
      parentId: rootId,
      title: 'Child',
      slug: `fenced-child-${randomUUID()}`,
      markdown: 'Child content',
    })
    onTestFinished(async () => {
      await caches.posts.delete(rootId, commentId)
    })
    const [root] = await getPostsByAnyBatch([rootId])
    if (!root) throw new Error('Expected root')
    await updatePost(user, root, { title: 'After invalidation' })
    const skipped = observePostCacheEvent('cache:set-skipped', rootId)
    try {
      const getRoots = caches.posts.cacheGetByAnyBatch<Post>(async ids =>
        ids.map(id => (id === rootId ? root : null)),
      )
      expect(await getRoots([rootId])).toMatchObject([{ title: 'Before invalidation' }])
      await waitForRealGlideEvent(skipped.promise, 'cache:set-skipped event')
      expect(await caches.posts.getBatch([rootId])).toEqual([null])
      const current = await getPostsWithRootsByAnyCached([commentId])
      expect(current.roots).toMatchObject([{ id: rootId, title: 'After invalidation' }])
    } finally {
      skipped.close()
    }
  })

  it('makes one cache read for fully cached posts and two when roots are needed', async () => {
    const user = await createTestUser()
    const rootId = await insertTestPost({
      createdById: user.id,
      title: 'Warm root',
      slug: `warm-root-${randomUUID()}`,
      markdown: 'Root content',
    })
    const commentId = await insertTestPost({
      createdById: user.id,
      postType: 'comment',
      rootId,
      parentId: rootId,
      title: 'Warm comment',
      slug: `warm-comment-${randomUUID()}`,
      markdown: 'Comment content',
    })
    const [rootPost, commentPost] = await getPostsByAnyBatch([rootId, commentId])
    if (!rootPost || !commentPost) throw new Error('Expected created posts')
    await caches.posts.setBatch([
      { key: rootId, value: rootPost },
      { key: commentId, value: commentPost },
    ])
    onTestFinished(async () => {
      await caches.posts.delete(rootId, commentId)
    })

    const emptyObserver = observePostCacheCalls()
    const emptyProfile = createRequestQueryProfile()
    try {
      const empty = await emptyProfile.run(() => getPostsWithRootsByAnyCached([]))
      expect(empty).toEqual({ posts: [], roots: [] })
      expect(emptyObserver.count()).toBe(0)
      expect(emptyProfile.summarize().totalQueries).toBe(0)
    } finally {
      emptyObserver.close()
    }

    const rootOnlyObserver = observePostCacheCalls()
    const rootOnlyProfile = createRequestQueryProfile()
    try {
      const result = await rootOnlyProfile.run(() => getPostsWithRootsByAnyCached([rootId]))
      expect(result.posts.map(post => post?.id)).toEqual([rootId])
      expect(result.roots).toEqual([])
      expect(rootOnlyObserver.count()).toBe(1)
      expect(rootOnlyProfile.summarize().totalQueries).toBe(0)
    } finally {
      rootOnlyObserver.close()
    }

    const commentWithRootObserver = observePostCacheCalls()
    const commentWithRootProfile = createRequestQueryProfile()
    try {
      const result = await commentWithRootProfile.run(() =>
        getPostsWithRootsByAnyCached([commentId, rootId]),
      )
      expect(result.posts.map(post => post?.id)).toEqual([commentId, rootId])
      expect(result.roots).toEqual([])
      expect(commentWithRootObserver.count()).toBe(1)
      expect(commentWithRootProfile.summarize().totalQueries).toBe(0)
    } finally {
      commentWithRootObserver.close()
    }

    const commentOnlyObserver = observePostCacheCalls()
    const commentOnlyProfile = createRequestQueryProfile()
    try {
      const result = await commentOnlyProfile.run(() => getPostsWithRootsByAnyCached([commentId]))
      expect(result.posts.map(post => post?.id)).toEqual([commentId])
      expect(result.roots.map(post => post?.id)).toEqual([rootId])
      expect(commentOnlyObserver.count()).toBe(2)
      expect(commentOnlyProfile.summarize().totalQueries).toBe(0)
    } finally {
      commentOnlyObserver.close()
    }
  })

  it('coalesces expiring and missing posts into one SQL query in one lookup', async () => {
    const user = await createTestUser()
    const staleId = await insertTestPost({
      createdById: user.id,
      title: 'Stale post',
      slug: `stale-post-${randomUUID()}`,
      markdown: 'Stale content',
    })
    const coldId = await insertTestPost({
      createdById: user.id,
      title: 'Cold post',
      slug: `cold-post-${randomUUID()}`,
      markdown: 'Cold content',
    })
    const [stalePost] = await getPostsByAnyBatch([staleId])
    if (!stalePost) throw new Error('Expected stale post')
    await caches.posts.set(staleId, stalePost, 60)
    onTestFinished(async () => {
      await caches.posts.delete(staleId, coldId)
    })

    const [staleSerializedKey] = caches.posts.getPhysicalCacheKeys([staleId]).serializedKeys
    if (!staleSerializedKey) throw new Error('Expected stale post cache key')
    const refreshed = observePostCacheEvent('cache:set', staleSerializedKey)

    const profile = createRequestQueryProfile()
    try {
      const result = await profile.run(() => getPostsWithRootsByAnyCached([staleId, coldId]))
      await waitForRealGlideEvent(refreshed.promise, 'stale post cache:set event')
      expect(result.posts.map(post => post?.id)).toEqual([staleId, coldId])
      expect(result.roots).toEqual([])
      expect(profile.summarize()).toMatchObject({ totalQueries: 1, repeats: [] })
    } finally {
      refreshed.close()
    }
  })
  it('invalidates warmed slug and id entries after a canonical post update', async () => {
    const user = await createTestUser({ administrator: true })
    const slug = `root-cache-before-${randomUUID()}`
    const id = await insertTestPost({
      createdById: user.id,
      title: 'Before update',
      slug,
      markdown: 'Original content',
    })
    const {
      posts: [post],
    } = await getPostsWithRootsByAnyCached([slug])
    if (!post) throw new Error('Expected created post')
    await caches.posts.setBatch([
      { key: slug, value: post },
      { key: id, value: post },
    ])
    const nextSlug = `root-cache-after-${randomUUID()}`
    await updatePost(user, post, { title: 'After update', slug: nextSlug })
    const result = await getPostsWithRootsByAnyCached([slug, id, nextSlug])
    for (const current of result.posts) {
      expect(current).toMatchObject({ id, title: 'After update', slug: nextSlug })
    }
  })
  it('loads cold posts and shared roots while preserving duplicates', async () => {
    const user = await createTestUser()
    const rootId = await insertTestPost({
      createdById: user.id,
      title: 'Cold root',
      slug: `cold-root-${randomUUID()}`,
      markdown: 'Root content',
    })
    const commentSlug = `cold-comment-${randomUUID()}`
    const commentId = await insertTestPost({
      createdById: user.id,
      postType: 'comment',
      rootId,
      parentId: rootId,
      title: 'Cold comment',
      slug: commentSlug,
      markdown: 'Comment content',
    })
    const result = await getPostsWithRootsByAnyCached([commentSlug, commentId])
    expect(result.posts.map(post => post?.id)).toEqual([commentId, commentId])
    expect(result.roots.map(post => post?.id)).toEqual([rootId])
  })

  it('loads roots for cached and cold comments and preserves negative hits', async () => {
    const user = await createTestUser()
    const cachedRootId = await insertTestPost({
      createdById: user.id,
      title: 'Cached root',
      slug: `cached-root-${randomUUID()}`,
      markdown: 'Root content',
    })
    const coldRootId = await insertTestPost({
      createdById: user.id,
      title: 'Cold root',
      slug: `cold-root-${randomUUID()}`,
      markdown: 'Root content',
    })
    const cachedCommentId = await insertTestPost({
      createdById: user.id,
      postType: 'comment',
      rootId: cachedRootId,
      parentId: cachedRootId,
      title: 'Cached comment',
      slug: `cached-comment-${randomUUID()}`,
      markdown: 'Comment content',
    })
    const coldCommentId = await insertTestPost({
      createdById: user.id,
      postType: 'comment',
      rootId: coldRootId,
      parentId: coldRootId,
      title: 'Cold comment',
      slug: `cold-comment-${randomUUID()}`,
      markdown: 'Comment content',
    })
    const [cachedPost] = await getPostsByAnyBatch([cachedCommentId])
    const missingId = randomUUID()
    await caches.posts.setBatch([
      { key: cachedCommentId, value: cachedPost },
      { key: missingId, value: null },
    ])
    const ids = [cachedCommentId, coldCommentId, missingId]
    const result = await getPostsWithRootsByAnyCached(ids)
    expect(result.posts.map(post => post?.id ?? null)).toEqual([
      cachedCommentId,
      coldCommentId,
      null,
    ])
    expect(result.roots.map(post => post?.id)).toEqual([cachedRootId, coldRootId])

    await caches.posts.setBatch(
      [...result.posts, ...result.roots].flatMap(post =>
        post ? [{ key: post.id, value: post }] : [],
      ),
    )
    const warm = await getPostsWithRootsByAnyCached(ids)
    expect(JSON.parse(JSON.stringify(warm))).toEqual(JSON.parse(JSON.stringify(result)))
    await caches.posts.delete(cachedRootId, coldRootId)
    const rootsExpired = await getPostsWithRootsByAnyCached(ids)
    expect(JSON.parse(JSON.stringify(rootsExpired))).toEqual(JSON.parse(JSON.stringify(result)))
  })
})
