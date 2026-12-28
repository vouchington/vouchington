import type { Post } from '@voucha/types/entities/post'
import { write } from '@data-stores/psql'
import { postFromView, type PostViewRow } from '@data-stores/psql/post-view-row'
import sql from 'sql-template-strings'

/**
 * The post's current `view_posts` row, the same row `getPostByAny` caches. A test that plants a
 * `caches.posts` entry to assert an invalidation stores this row. The post cache is shared with
 * every test that reads posts by id, and those readers use whatever the entry holds as a `Post`: a
 * placeholder such as `{ stale: true }` has no `title`, `id` or `post_type`, and a concurrent reader
 * that hits it throws far from the test that wrote it. Never write a non-`Post` value to
 * `caches.posts`.
 *
 * Raw SQL rather than `@services/posts`, because test-helpers cannot depend on a service package.
 * Reads through `write()`, the primary connection, because callers read posts they just inserted.
 */
export async function readPostCacheRowForTest(postId: string): Promise<Post> {
  const { rows } = await write<PostViewRow>(sql`/* readPostCacheRowForTest */
    SELECT * FROM view_posts WHERE id = ${postId} LIMIT 1
  `)
  const row = rows[0]
  if (!row) throw new Error(`Post ${postId} does not exist`)
  return postFromView(row)
}
