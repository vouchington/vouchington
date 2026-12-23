import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueEvalContinuation } from '@queues/background/enqueues/evals'
import { nextStep, isDecisionArm } from './rounds.mts'
import { hasPendingReceipts, checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import assert from 'http-assert'
import { getEvalCaseIdsForSettlement, getEvalCasesForRun } from '@services/evals/case-reads'
import { recordEvalRun } from '@services/evals/runs'
import { loadEvalJobActor } from '@services/evals/authorization'

export async function loadCases(job: EvalJob) {
  const { plannedCases, keyId } = job.progress
  const caseIds = plannedCases.map(row => row.id)
  const rows = await getEvalCasesForRun(
    job.eval_set_id,
    caseIds,
    keyId === null ? 'platform' : 'byo',
  )
  assert(rows.length === caseIds.length, 403, 'Eval cases unavailable')
  const targets = new Map(plannedCases.map(row => [row.id, row]))
  return rows.map(row => ({
    ...row,
    ...targets.get(row.id)!,
  }))
}

function addAgentCost(sum: number, item: { cost_microunits: number }) {
  return sum + item.cost_microunits
}

export async function publish(job: EvalJob, attempts = job.progress.attempts) {
  const { arms, keyId, planned } = job.progress
  await recordEvalRun(
    await loadEvalJobActor(job.requested_by_id),
    {
      eval_set_id: job.eval_set_id,
      arms,
      byo_key_id: keyId,
      attempts_per_arm: planned,
      is_complete_suite: job.progress.completeSuite === true,
      planned_cases: job.progress.plannedCases,
      // A pruned case cannot own an attempt, but its provider receipt is still billable.
      agent_cost_microunits:
        job.progress.attempts.reduce(addAgentCost, 0) +
        (job.progress.pendingJudge ?? []).reduce(addAgentCost, 0),
      judge_cost_microunits: job.progress.judgeCostMicrounits ?? 0,
      judge_prompt_version_id: job.progress.judge?.prompt_version_id ?? null,
      judge_provider: job.progress.judge?.provider ?? null,
      judge_model: job.progress.judge?.model ?? null,
      status: job.progress.refusal
        ? 'cancelled'
        : attempts.some(a => a.error_kind !== null)
          ? 'failed'
          : 'completed',
    },
    attempts,
    job,
  )
}

export async function closeRefusedJob(job: EvalJob) {
  const p = job.progress
  const cases = await getEvalCaseIdsForSettlement(
    job.eval_set_id,
    p.plannedCases.map(row => row.id),
    p.keyId === null ? 'platform' : 'byo',
  )
  const ids = new Set(cases.map(c => c.id))
  const attempts = [
    ...p.attempts.filter(a => ids.has(a.eval_case_id)),
    ...(p.pendingJudge ?? []).flatMap(item =>
      ids.has(item.eval_case_id)
        ? [
            {
              prompt_version_id: item.prompt_version_id,
              eval_case_id: item.eval_case_id,
              attempt_number: item.attempt_number,
              cost_microunits: item.cost_microunits,
              passed: null,
              error_kind: 'cancelled' as const,
              raw_output: null,
              candidate_scores: {},
              grader_detail: { reason: p.refusal },
            },
          ]
        : [],
    ),
  ]
  const arm = p.arms[p.armIndex]!
  const first = cases[0]
  if (
    first &&
    !attempts.some(
      a => a.prompt_version_id === arm.prompt_version_id && a.eval_case_id === first.id,
    )
  ) {
    attempts.push({
      prompt_version_id: arm.prompt_version_id,
      eval_case_id: first.id,
      attempt_number: 1,
      cost_microunits: 0,
      passed: null,
      error_kind: 'cancelled',
      raw_output: null,
      candidate_scores: {},
      grader_detail: { reason: p.refusal },
    })
  }
  await publish(job, attempts)
}

export async function checkpointImmediateStep(job: EvalJob, agentTopics = false) {
  if (!(await checkpointEvalJob(job, 0))) return
  const { phase, arms, armIndex } = job.progress
  if (
    agentTopics ||
    phase === 'judging' ||
    (phase === 'ready' && (job.progress.keyId !== null || isDecisionArm(arms[armIndex]!)))
  ) {
    await awaitReportedEnqueueAdmission(() => enqueueEvalContinuation(job.id, job.revision))
  }
}

export async function advanceRound(job: EvalJob, cases: Awaited<ReturnType<typeof loadCases>>) {
  const p = job.progress
  if (p.refusal) {
    if (hasPendingReceipts(p)) return checkpointEvalJob(job, 0)
    return closeRefusedJob(job)
  }
  const next = nextStep(p, cases)
  if (next) return checkpointImmediateStep({ ...job, progress: next })
  if (
    !p.completeSuite &&
    !p.pilot &&
    p.round === 1 &&
    !p.attempts.some(a => a.error_kind === 'spend_cap')
  ) {
    const second = nextStep({ ...p, round: 2 }, cases)
    if (second) return checkpointImmediateStep({ ...job, progress: second })
  }
  return publish(job)
}

// A billing checkpoint contains an interrupted placeholder. Replace it before
// publishing so a lost publication can retry without repeating the conversation.
export async function checkpointFinalAttempt(job: EvalJob, refusal?: string) {
  const p = job.progress
  const current = p.attempts.at(-1)!
  const final: EvalJob =
    refusal === undefined
      ? job
      : {
          ...job,
          progress: {
            ...p,
            refusal,
            attempts: [
              ...p.attempts.slice(0, -1),
              {
                ...current,
                passed: null,
                error_kind: 'cancelled',
                grader_detail: { reason: refusal },
              },
            ],
          },
        }
  return (await checkpointEvalJob(final, 600)) ? final : undefined
}
