import { caches } from '@services/entity-cache/caches'
import { getPostByAny } from '@services/posts/get'

/**
 * Plants the post's current row in the shared post cache, so a test can assert that an
 * invalidation removes the entry. The cache is shared with every test that reads posts by id, and
 * those readers use whatever the entry holds as a `Post`. A placeholder such as `{ stale: true }`
 * has no `title`, `id` or `post_type`, and a concurrent reader that hits it throws far from the
 * test that wrote it. Never write a non-`Post` value to `caches.posts`.
 */
export async function cachePostForTest(postId: string): Promise<void> {
  const post = await getPostByAny(postId)
  if (!post) throw new Error(`Post ${postId} does not exist`)
  await caches.posts.set(postId, post)
}
