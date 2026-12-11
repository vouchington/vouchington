import type { TransactionQuery } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export async function assertRatingsNotAllSame(query: TransactionQuery, postId: string) {
  const { rows } = await query(sql`/* assertRatingsNotAllSame */
    SELECT COUNT(*) AS total, COUNT(DISTINCT rating) AS distinct_ratings
    FROM post_review_topic_ratings
    WHERE post_id = ${postId}
  `)
  const total = Number(rows[0].total)
  const distinctRatings = Number(rows[0].distinct_ratings)
  assert(
    total < 2 || distinctRatings > 1,
    422,
    'Ratings must not all be the same when comparing multiple topics',
  )
}

export async function assertRatingCountBelowLimit(
  query: TransactionQuery,
  postId: string,
  maxItems: number,
) {
  const { rows } = await query(sql`/* assertRatingCountBelowLimit */
    SELECT COUNT(*)::int AS total
    FROM post_review_topic_ratings
    WHERE post_id = ${postId}
  `)
  assert(
    Number(rows[0].total) < maxItems,
    422,
    `Review topic ratings must not exceed ${maxItems} items`,
  )
}
