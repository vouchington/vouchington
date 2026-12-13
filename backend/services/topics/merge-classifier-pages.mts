import type { TransactionQuery } from '@data-stores/psql'

const children = [
  'classifier_decision_batch_candidates',
  'classifier_candidate_community_overrides',
  'classifier_candidate_thresholds',
] as const

/** Drain each child's fan-out before removing the candidate that formerly cascaded them all. */
export async function processTopicMergeClassifierPage(
  query: TransactionQuery,
  sourceId: string,
  phase: number,
  limit: number,
): Promise<{ phase: number; hasMore: boolean }> {
  const { rows } = await query<{ id: string }>(
    `/* processTopicMergeClassifierPage candidate */
    SELECT id FROM classifier_candidates WHERE topic_id = $1::uuid ORDER BY id LIMIT 1`,
    [sourceId],
  )
  if (!rows.length) return { phase: 0, hasMore: false }
  const candidateId = rows[0]!.id
  // Keep the phase inventory and tuple-based page together. The bounded DELETE rule
  // cannot prove the (tableoid, ctid) join on literal branches.
  const table = children[phase]
  if (table) {
    // A concurrent update can replace every selected tuple. Advance only after an empty read.
    const {
      rows: [page],
    } = await query<{ selected: boolean }>(
      `/* processTopicMergeClassifierPage children */
      WITH page AS MATERIALIZED (
        SELECT tableoid, ctid FROM ${table} WHERE candidate_id = $1::uuid LIMIT $2
      ), removed AS (
        DELETE FROM ${table} target USING page
        WHERE target.tableoid = page.tableoid AND target.ctid = page.ctid
          AND target.candidate_id = $1::uuid
      )
      SELECT EXISTS (SELECT 1 FROM page) AS selected`,
      [candidateId, limit],
    )
    return { phase: page!.selected ? phase : phase + 1, hasMore: true }
  }
  await query(
    `/* processTopicMergeClassifierPage delete */ DELETE FROM classifier_candidates WHERE id = $1::uuid AND topic_id = $2::uuid`,
    [candidateId, sourceId],
  )
  return { phase: 0, hasMore: true }
}
