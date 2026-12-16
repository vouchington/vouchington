import type { BilledModelResponse } from '@vouchington/ai/providers'
import { write, type QueryExecutor } from '@data-stores/psql'
import { getEvalConfig } from './config.mts'
import type { Attempt, Run } from './run-types.mts'

type EvalJudgeConfig = {
  prompt_version_id: string
  provider: 'anthropic' | 'openai' | 'gemini'
  model: string
}

export type EvalJudgeVote =
  | {
      vote: number
      passed: boolean
      checks: Record<string, { pass: boolean; reason: string }>
    }
  | {
      vote: number
      passed: null
      error_kind: 'provider' | 'invalid_output' | 'timeout' | 'spend_cap'
      detail?: Record<string, unknown>
    }

export type PendingJudgeAttempt = {
  prompt_version_id: string
  eval_case_id: string
  attempt_number: number
  raw_output: { title: string; ai_summary_markdown: string }
  cost_microunits: number
  unpriced: boolean
  deterministic: Record<string, unknown>
  judgeCostMicrounits: number
  judgeUnpriced: boolean
  votes: EvalJudgeVote[]
}

export type Progress = {
  arms: Run['arms']
  plannedCases: Run['planned_cases']
  planned: number
  completeSuite?: boolean
  pilot: boolean
  keyId: string | null
  armIndex: number
  round: number
  attempts: Attempt[]
  judge?: EvalJudgeConfig
  judgeCostMicrounits?: number
  pendingJudge?: PendingJudgeAttempt[]
  pendingUsage?: (Omit<BilledModelResponse, 'responseId'> & {
    receivedAt: string
    agentSlug?: 'eval' | 'eval-byo' | 'eval-judge'
    promptVersionId?: string
    resolvedModel?: string
  })[]
  pending?: Record<string, { id: string; caseId: string; ordinal: number }[]>
  refusal?: string
  phase: 'ready' | 'submitting' | 'polling' | 'judging' | 'graded'
}

export type EvalJob = {
  id: string
  requested_by_id: string
  eval_set_id: string
  revision: number
  community_id: string | null
  timed_out: boolean
  receipts_expired: boolean
  progress: Progress
}

export function hasPendingReceipts(progress: Progress) {
  return (
    Boolean(progress.pendingUsage?.length) ||
    Object.values(progress.pending ?? {}).some(entries => entries.length > 0)
  )
}

function storedProgress({ pilot, keyId, ...progress }: Progress) {
  return { pilot, keyId, json: JSON.stringify(progress) }
}

export async function saveEvalJob(
  actor: string,
  setId: string,
  progress: Progress,
  query: QueryExecutor = write,
) {
  const { pilot, keyId, json } = storedProgress(progress)
  // lock-reason: prevents: restoring requester identity after deletion; writer: deleteUser.
  const { rows } = await query<{ id: string }>(
    `/* saveEvalJob */
     INSERT INTO eval_jobs (requested_by_id, eval_set_id, progress, has_pending_receipts, is_pilot, byo_key_id, personal_model)
     SELECT $1, $2, $3, $4, $5, $6, $7 FROM fn_lock_active_user_for_mutation($1)
     RETURNING id`,
    [
      actor,
      setId,
      json,
      hasPendingReceipts(progress),
      pilot,
      keyId,
      keyId === null ? null : progress.arms[0]!.model,
    ],
  )
  return rows[0]!.id
}

// Leave one day for timeout publication, or half a day for a one-day retention window.
function executionHours(retentionDays: number) {
  return Math.max(12, (retentionDays - 1) * 24)
}

export async function listDueEvalJobs(pageSize: number) {
  const { adminEnabled, moderatorEnabled, jobRetentionDays } = getEvalConfig()
  // A paid receipt outlives the execution window. Recheck after any concurrent checkpoint.
  await write(
    `/* expireEvalJobs */
     DELETE FROM eval_jobs WHERE id IN (
       SELECT id FROM eval_jobs WHERE id < fn_min_uuidv7(now() - $2::integer * interval '1 day')
         AND NOT has_pending_receipts
       ORDER BY id LIMIT $1
     ) AND NOT has_pending_receipts`,
    [pageSize, jobRetentionDays],
  )
  // Disabled scopes can only settle existing receipts after the execution deadline.
  const { rows } = await write<{ id: string }>(
    `/* listDueEvalJobs */
     SELECT j.id FROM eval_jobs j JOIN eval_sets s ON j.eval_set_id = s.id
     WHERE j.due_at <= now()
       AND (CASE WHEN s.community_id IS NULL THEN $1::boolean ELSE $2::boolean END
         OR (j.id < fn_min_uuidv7(now() - make_interval(hours => $4))
           AND j.has_pending_receipts))
     ORDER BY j.due_at, j.id LIMIT $3`,
    [adminEnabled, moderatorEnabled, pageSize, executionHours(jobRetentionDays)],
  )
  return rows.map(row => row.id)
}

// Reclaiming a lost delivery fences the old worker. Only the current revision can
// advance the state or consume the job in the publication transaction.
export async function claimEvalJob(id: string) {
  const { adminEnabled, moderatorEnabled, jobRetentionDays, receiptRetentionDays } = getEvalConfig()
  const { rows } = await write<
    Omit<EvalJob, 'progress'> & {
      progress: Omit<Progress, 'pilot' | 'keyId'>
      is_pilot: boolean
      byo_key_id: string | null
    }
  >(
    `/* claimEvalJob */
     UPDATE eval_jobs j SET revision = revision + 1, due_at = now() + interval '10 minutes'
     FROM eval_sets s WHERE j.id = $1 AND j.eval_set_id = s.id AND j.due_at <= now()
       AND (CASE WHEN s.community_id IS NULL THEN $2::boolean ELSE $3::boolean END
         OR (j.id < fn_min_uuidv7(now() - make_interval(hours => $4))
           AND j.has_pending_receipts))
     RETURNING j.id, j.eval_set_id, j.requested_by_id, j.revision, j.is_pilot, j.byo_key_id, j.progress, s.community_id,
       j.id < fn_min_uuidv7(now() - make_interval(hours => $4)) AS timed_out,
       j.has_pending_receipts AND j.id < fn_min_uuidv7(now() - make_interval(days => $5)) AS receipts_expired`,
    [id, adminEnabled, moderatorEnabled, executionHours(jobRetentionDays), receiptRetentionDays],
  )
  if (!rows[0]) return undefined
  const { is_pilot, byo_key_id, progress, ...job } = rows[0]
  return { ...job, progress: { ...progress, pilot: is_pilot, keyId: byo_key_id } }
}

export async function checkpointEvalJob(
  job: EvalJob,
  delaySeconds: number,
  { query = write }: { query?: QueryExecutor } = {},
) {
  const { rowCount } = await query(
    `/* checkpointEvalJob */
     UPDATE eval_jobs SET progress = $3, has_pending_receipts = $5, due_at = now() + make_interval(secs => $4)
     WHERE id = $1 AND revision = $2`,
    [
      job.id,
      job.revision,
      storedProgress(job.progress).json,
      delaySeconds,
      // A cancelled run still owes terminal history after its last charge posts.
      job.timed_out || Boolean(job.progress.refusal) || hasPendingReceipts(job.progress),
    ],
  )
  return rowCount === 1
}

export async function evalRequesterDeleted(job: EvalJob, query: QueryExecutor = write) {
  const { rowCount } = await query(
    `/* activeEvalRequester */
     SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL`,
    [job.requested_by_id],
  )
  return rowCount === 0
}

export async function deferEvalPoll({ id, revision }: EvalJob) {
  const { rowCount } = await write(
    `/* deferEvalPoll */
     UPDATE eval_jobs SET due_at = now() + interval '1 minute'
     WHERE id = $1 AND revision = $2`,
    [id, revision],
  )
  return rowCount === 1
}
