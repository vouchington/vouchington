import { getEvalConfig } from '@services/evals/config'
import type { Prompt } from '@services/evals/admission'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { prepareEvalDecision, runEvalDecision } from './decisions.mts'
import { saveRunnerAttempt, type UsageWriter } from './usage.mts'
import { evalPilotFailure } from './execution.mts'
import { checkpointImmediateStep } from './history.mts'
import { reportFailure } from './failures.mts'
import { decided, type planRequests } from './rounds.mts'
import type { JsonBatchResult } from '@modules/model-providers'

export type DecisionDependencies = {
  recordUsage?: UsageWriter
  decide?: typeof runEvalDecision
  checkCap?: typeof assertDailySpendCapNotBreached
}

type Planned = ReturnType<typeof planRequests>

// Each synchronous Decisions request has its own spend check and replay fence.
// Requeue after each page so one comparison cannot monopolize the lane.
export async function scoreDecisions(
  job: EvalJob,
  prompt: Prompt,
  planned: Planned,
  deps: DecisionDependencies,
) {
  const p = job.progress
  const arm = p.arms[p.armIndex]!
  const observed = new Set<string>()
  const passes = new Map<string, number>()
  for (const attempt of p.attempts) {
    if (attempt.prompt_version_id !== arm.prompt_version_id) continue
    const caseId = attempt.eval_case_id
    observed.add(`${caseId}_${attempt.attempt_number}`)
    if (attempt.passed) passes.set(caseId, (passes.get(caseId) ?? 0) + 1)
  }
  const { decisionsPageSize } = getEvalConfig()
  let count = 0
  let capped = false
  /* oxlint-disable no-await-in-loop -- serialize paid calls and fence each one before dispatch */
  for (const { snapshot, ordinal, id } of planned) {
    if (observed.has(id)) continue
    const successes = passes.get(snapshot.id) ?? 0
    if (ordinal > 2 && decided(snapshot.priority, p.planned, successes, p.planned - ordinal + 1))
      continue
    if (!capped && count++ >= decisionsPageSize) {
      // no-mistakes-disable-next-line query-reached-per-item: one checkpoint per page, immediately followed by return
      await checkpointImmediateStep(job)
      return false
    }
    let result: JsonBatchResult<unknown> = { error: 'provider' }
    let detail: ReturnType<typeof reportFailure> | undefined
    if (p.phase === 'ready' && !capped) {
      let request
      try {
        request = await prepareEvalDecision(prompt.prompt, snapshot, prompt.community_prompt)
      } catch (err) {
        if (!(err instanceof TypeError || err instanceof RangeError)) throw err
        result = { error: 'invalid_output' }
      }
      if (request) {
        capped = Boolean(await (deps.checkCap ?? assertDailySpendCapNotBreached)('eval'))
        if (!capped) {
          p.phase = 'submitting'
          // no-mistakes-disable-next-line query-reached-per-item: fence each physical Decisions call against replay before any spend
          if (!(await checkpointEvalJob(job, 600))) return false
          try {
            result = await (deps.decide ?? runEvalDecision)(prompt.model, request)
          } catch (err) {
            detail = reportFailure(job, 'decisions', err)
            result = evalPilotFailure(err)
          }
        }
      }
    }
    // no-mistakes-disable-next-line query-reached-per-item: each synchronous response has a separate idempotent ledger claim before the next paid request
    const attempt = await saveRunnerAttempt(
      job,
      {
        snapshot,
        promptVersionId: arm.prompt_version_id,
        attemptNumber: ordinal,
        communityId: job.community_id,
        byo: false,
        threshold: prompt.threshold,
        result,
        detail,
      },
      deps.recordUsage,
    )
    if (!attempt) return false
    if (attempt.passed) passes.set(snapshot.id, successes + 1)
    if (capped) attempt.error_kind = 'spend_cap'
  }
  /* oxlint-enable no-await-in-loop */
  return true
}
