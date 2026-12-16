import { onTestFinished } from 'vitest'
import { write } from '@data-stores/psql'

export async function prioritizeEvalJob(id: string) {
  await write("/* prioritizeEvalJob */ UPDATE eval_jobs SET due_at = '-infinity' WHERE id = $1", [
    id,
  ])
}

export async function ageEvalJob(id: string) {
  const { rows } = await write<{ id: string }>(
    `/* ageEvalJob */
     UPDATE eval_jobs SET id = uuidv7(interval '-8 days'), due_at = '-infinity' WHERE id = $1 RETURNING id`,
    [id],
  )
  const agedId = rows[0]!.id
  onTestFinished(async () => {
    await write('/* cleanupAgedEvalJob */ DELETE FROM eval_jobs WHERE id = $1', [agedId])
  })
  return agedId
}

export async function changeProgressDuringPoll(id: string) {
  const { rows } = await write<{ progress: unknown; due_at: Date }>(
    `/* changeProgressDuringPoll */
     UPDATE eval_jobs SET progress = progress || $2::jsonb
     WHERE id = $1 RETURNING progress, due_at`,
    [id, JSON.stringify({ judgeCostMicrounits: 123 })],
  )
  return rows[0]!
}

export async function readEvalPollState(id: string) {
  const { rows } = await write<{ progress: unknown; due_at: Date; deferred: boolean }>(
    `/* readEvalPollState */
     SELECT progress, due_at, due_at > now() AS deferred FROM eval_jobs WHERE id = $1`,
    [id],
  )
  return rows[0]!
}
