import type { TransactionQuery } from '@data-stores/psql/types'
import type { ReviewSuccessionGroup } from './types.mts'

type GroupRow = { author_user_id: string; topic_ids: string[] }

/** One post's ordered history walk; topic projections execute only for the selected rows. */
export async function listReviewSuccessionGroupPage(
  query: TransactionQuery,
  postId: string,
  afterId: string | null,
  limit: number,
): Promise<{ groups: ReviewSuccessionGroup[]; nextCursor: string | null }> {
  // Keep the parent as a leading range so generic plans retain the ordered composite walk.
  const { rows: history } = await query<GroupRow & { id: string }>(
    `/* listReviewSuccessionHistoryPage */
    SELECT succession.id, succession.author_user_id,
      -- no-mistakes-disable-next-line postgres-bounded-statements -- The outer keyset page limits succession IDs and each topic set is keyed by its succession. Restoration compares complete historical topic sets, so trimming one set could match the wrong review.
      ARRAY(SELECT topic.topic_id FROM review_succession_topics topic
        WHERE topic.review_succession_id = succession.id ORDER BY topic.topic_id) AS topic_ids
    FROM review_successions succession
    WHERE succession.successor_post_id BETWEEN $1::uuid AND $1::uuid
      AND (succession.successor_post_id, succession.id) > ($1::uuid, $2::uuid)
      AND (succession.successor_post_id, succession.id) <= ($1::uuid, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)
      AND succession.automatically_restored_at IS NULL AND succession.manual_override_at IS NULL
    ORDER BY succession.successor_post_id, succession.id LIMIT $3`,
    [postId, afterId ?? '00000000-0000-0000-0000-000000000000', limit],
  )
  // Rating writers apply the content limit to every author (best effort under concurrency).
  // Preserve their complete sets; unlimited general authored categories are independent.
  const direct = afterId
    ? []
    : (
        await query<GroupRow>(
          `/* listReviewSuccessionGroups */
    SELECT review.created_by_id AS author_user_id,
      ARRAY_AGG(rating.topic_id ORDER BY rating.topic_id) AS topic_ids
    FROM posts review
    JOIN post_review_topic_ratings rating ON rating.post_id = review.id
    WHERE review.id = $1::uuid
      AND review.post_type = 'review' AND review.root_post_id IS NULL
      AND review.created_by_id IS NOT NULL
    GROUP BY review.id, review.created_by_id
    UNION ALL
    SELECT succession.author_user_id,
      -- no-mistakes-disable-next-line postgres-bounded-statements -- The first page looks up the predecessor’s succession by post ID and hydrates its keyed topic set. Restoration needs the original complete set, including overages from best-effort rating admission.
      ARRAY(SELECT topic.topic_id FROM review_succession_topics topic
        WHERE topic.review_succession_id = succession.id ORDER BY topic.topic_id) AS topic_ids
    FROM review_successions succession
    WHERE succession.predecessor_post_id = $1::uuid
      AND succession.automatically_restored_at IS NULL AND succession.manual_override_at IS NULL`,
          [postId],
        )
      ).rows
  const groups = new Map<string, ReviewSuccessionGroup>()
  for (const row of [...direct, ...history]) {
    if (row.topic_ids.length === 0) continue
    groups.set(`${row.author_user_id}:${row.topic_ids.join(',')}`, {
      authorUserId: row.author_user_id,
      topicIds: row.topic_ids,
    })
  }
  return {
    groups: [...groups.entries()]
      .toSorted(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([, group]) => group),
    nextCursor: history.length === limit ? history.at(-1)!.id : null,
  }
}
