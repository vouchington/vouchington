import type { TransactionQuery } from '@data-stores/psql'

export type ContentHistoryKind =
  | 'post_revisions'
  | 'topic_revisions'
  | 'post_clearance_changes'
  | 'community_post_review_changes'

type Candidate = { id: string }

export async function listRawContentHistoryCandidates(
  query: TransactionQuery,
  kind: ContentHistoryKind,
  params: (string | number | null)[],
): Promise<Candidate[]> {
  switch (kind) {
    case 'post_revisions': {
      const { rows } = await query<Candidate>(
        `/* listRawPostRevisionsCandidates */
         SELECT id FROM post_revisions
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'topic_revisions': {
      const { rows } = await query<Candidate>(
        `/* listRawTopicRevisionsCandidates */
         SELECT id FROM topic_revisions
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'post_clearance_changes': {
      const { rows } = await query<Candidate>(
        `/* listRawPostClearanceChangesCandidates */
         SELECT id FROM post_clearance_changes
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
    case 'community_post_review_changes': {
      const { rows } = await query<Candidate>(
        `/* listRawCommunityPostReviewChangesCandidates */
         SELECT id FROM community_post_review_changes
         WHERE id >= COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id > COALESCE($1::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND id < $2::uuid
         ORDER BY id LIMIT $4`,
        params,
      )
      return rows
    }
  }
}
