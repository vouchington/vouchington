import { write } from '@data-stores/psql'

export async function readStoredEvalCase(caseId: string) {
  const { rows } = await write<{ suite: unknown; fixture: unknown }>(
    `/* readStoredEvalCase */
     SELECT to_jsonb(s) AS suite, to_jsonb(e) AS fixture
     FROM eval_cases e JOIN eval_sets s ON s.id = e.eval_set_id WHERE e.id = $1`,
    [caseId],
  )
  return rows[0]
}
