import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import { getPostsByAnyBatch } from '@services/posts/get-batch'
import type { Post } from '@services/posts/types'

const loadPosts = fillFromPrimary((ids: string[]) => getPostsByAnyBatch(ids))

/** Coalesce this cache read's synchronous stale refresh and foreground miss callbacks. */
async function getPosts(identifiers: string[]): Promise<Array<Post | null | undefined>> {
  if (identifiers.length === 0) return []
  const pending = new Set<string>()
  let collecting = true
  let loading: Promise<Map<string, Post | null>> | undefined
  const get = caches.posts.cacheGetByAnyBatch<Post>(async misses => {
    // Refresh-ahead tasks after this invocation use their own current database snapshot.
    if (!collecting) return loadPosts(misses)
    for (const id of misses) pending.add(id)
    // The cache registers refresh-ahead and foreground misses in the same turn.
    // Let both register before issuing one database batch.
    loading ??= Promise.resolve().then(async () => {
      collecting = false
      const ids = [...pending]
      const rows = await loadPosts(ids)
      return new Map(ids.map((id, index) => [id.trim().toLowerCase(), rows[index] ?? null]))
    })
    const rows = await loading
    return misses.map(id => rows.get(id.trim().toLowerCase()) ?? null)
  })
  const results = await get(identifiers)
  collecting = false
  return results
}

/**
 * Keep individual post cache entries and their refresh/invalidation behavior intact. Fills read the
 * primary, because post writes evict these entries.
 */
export async function getPostsWithRootsByAnyCached(postIds: string[]) {
  const posts = await getPosts(postIds)
  const requestedIds = new Set([
    ...postIds.map(id => id.trim().toLowerCase()),
    ...posts.flatMap(post => (post ? [post.id] : [])),
  ])
  const rootIds = [
    ...new Set(posts.flatMap(post => (post?.root_post_id ? [post.root_post_id] : []))),
  ].filter(id => !requestedIds.has(id))
  const roots = rootIds.length ? await getPosts(rootIds) : []
  return { posts, roots }
}
