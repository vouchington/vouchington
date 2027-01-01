import { randomInt } from 'node:crypto'
import { read } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import sql, { type SQLStatement } from 'sql-template-strings'

const LAST_DELIVERY_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff'

/**
 * A creation second and vote count that other tests are not expected to share. Posts built from
 * both stay adjacent in every feed order, so no other test's post can rank between them. The
 * year keeps the posts' ids above ids made from the real clock.
 */
export function createFeedWalkWindow() {
  const baseMs = Date.UTC(4000, 0, 1) + randomInt(0, 1_000_000_000) * 1_000
  return {
    votesScoreUp: randomInt(1_000_000, 2_000_000),
    at: (offsetMs: number) => new Date(baseMs + offsetMs),
  }
}

/**
 * A cursor that makes the post the first one a feed walk inspects. Posts that other tests rank
 * higher then cannot use up the walk's inspected rows. `hotRank` is the production hot rank
 * expression over `posts`.
 */
export async function getFeedCursorAtPost(
  postId: string,
  sort: 'new' | 'hot' | 'best',
  asOf: Date,
  hotRank: SQLStatement,
): Promise<string> {
  const { rows } = await read<{ created_at: Date; best_score: number; hot_score: number }>(
    sql`/* getFeedCursorAtPost */
      SELECT posts.created_at, posts.votes_score_sort AS best_score, `
      .append(hotRank)
      .append(sql` AS hot_score FROM posts WHERE posts.id = ${postId}`),
  )
  const [post] = rows
  if (!post) throw new Error(`Post not found: ${postId}`)
  if (sort === 'new')
    return encodeCursor({
      timestamp: `${post.created_at.toISOString().slice(0, -1)}999Z`,
      id: postId,
    })
  const key = { post_id: postId, id: LAST_DELIVERY_ID }
  return sort === 'hot'
    ? encodeCursor({ ...key, score: post.hot_score, as_of: asOf.getTime() })
    : encodeCursor({ ...key, score: post.best_score })
}
