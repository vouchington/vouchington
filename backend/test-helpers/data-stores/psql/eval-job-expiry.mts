import { write } from '@data-stores/psql'

export async function ageEvalJob(id: string) {
  const { rows } = await write<{ id: string }>(
    `/* ageEvalJob */
     UPDATE eval_jobs SET id = uuidv7(interval '-8 days'), due_at = '-infinity' WHERE id = $1 RETURNING id`,
    [id],
  )
  return rows[0]!.id
}
