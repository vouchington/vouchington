import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type ProofExpiryCursor = { deadline: string; id: string }

/** Read a bounded index-ordered window before testing post and evidence eligibility. */
export async function readProofExpiryCandidates(input: {
  evaluatedAt: string
  after?: ProofExpiryCursor
  limit: number
}) {
  const { rows } = await write<{
    id: string
    post_id: string
    deadline: string
    eligible: boolean
  }>(sql`
    /* readProofExpiryCandidates */
    WITH candidates AS MATERIALIZED (
      SELECT id, post_id, proof_deadline_at
      FROM moderation_reports
      WHERE reviewed_at IS NULL AND proof_deadline_at IS NOT NULL AND proof_received_at IS NULL
        AND proof_deadline_at <= ${input.evaluatedAt}::timestamptz
        AND (${input.after?.deadline ?? null}::timestamptz IS NULL OR
          (proof_deadline_at, id) > (${input.after?.deadline ?? null}::timestamptz, ${input.after?.id ?? null}::uuid))
      ORDER BY proof_deadline_at, id
      LIMIT ${input.limit}
    )
    SELECT c.id, c.post_id, c.proof_deadline_at::text AS deadline,
      (EXISTS (SELECT 1 FROM posts p
        WHERE p.id = c.post_id AND p.deleted_at IS NULL AND p.rejected_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM post_proof_legal_holds hold
          WHERE hold.post_id = c.post_id AND hold.released_at IS NULL)) AS eligible
    FROM candidates c ORDER BY c.proof_deadline_at, c.id
  `)
  return rows
}
