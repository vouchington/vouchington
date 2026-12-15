import { openRouterDecision } from '@modules/structured-decisions'
import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { moderatorEvalsEnabled } from '@services/evals/moderator-evals-config'
import { createJsonProvider, type JsonBatchResult } from '@modules/model-providers'
import { claimPersonalCall } from '@services/evals/provider-keys'
import { classifierEvalContext, prepareEvalRequest, evalPilotFailure } from './execution.mts'
import assert from 'http-assert'
import { getEvalConfig } from '@services/evals/config'
import type { Prompt } from '@services/evals/admission-classifiers'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { prepareEvalDecision, runEvalDecision } from './decisions.mts'
import { saveRunnerAttempt, type UsageWriter } from './usage.mts'
import { checkpointImmediateStep } from './history.mts'
import { reportFailure } from './failures.mts'
import { armGrades, countGrade, decided, type planRequests } from './rounds.mts'

export type DecisionDependencies = {
  decisionFetch?: import('@modules/structured-decisions').StructuredDecisionFetch
  personalGenerate?: typeof import('@modules/model-providers').generateJson<unknown>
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
  const grades = armGrades(p)
  for (const attempt of p.attempts) {
    if (attempt.prompt_version_id !== arm.prompt_version_id) continue
    const caseId = attempt.eval_case_id
    observed.add(`${caseId}_${attempt.attempt_number}`)
  }
  const { primitive, bounds } = classifierEvalContext(arm, prompt)
  const { decisionsPageSize } = getEvalConfig()
  let count = 0
  let capped = false
  /* oxlint-disable no-await-in-loop -- serialize paid calls and fence each one before dispatch */
  for (const { snapshot, ordinal, id } of planned) {
    if (observed.has(id)) continue
    if (!p.completeSuite && ordinal > 2 && decided(snapshot, p.planned, grades.get(snapshot.id)))
      continue
    if (!capped && count++ >= decisionsPageSize) {
      // no-mistakes-disable-next-line query-reached-per-item: one checkpoint per page, immediately followed by return
      await checkpointImmediateStep(job)
      return false
    }
    let result: JsonBatchResult<unknown> = { error: 'provider' }
    let detail: ReturnType<typeof reportFailure> | undefined
    if (p.phase === 'ready' && !capped) {
      let dispatch: (() => Promise<JsonBatchResult<unknown> | undefined>) | undefined
      try {
        const keyId = p.keyId
        if (
          keyId !== null &&
          (snapshot.grader_kind === 'topics' || snapshot.grader_kind === 'story_choice')
        ) {
          const provider = arm.provider
          assert(provider !== 'typesafe', 403, 'Eval key unavailable')
          const request = await prepareEvalRequest(prompt.prompt, snapshot, job.requested_by_id)
          dispatch = async () => {
            assert(moderatorEvalsEnabled(), 404, 'Personal eval keys unavailable')
            const key = await claimPersonalCall(job, keyId, provider)
            if (key === undefined) return undefined
            const client = createJsonProvider({ provider, model: arm.model }, key)
            const options = {
              signal: AbortSignal.timeout(
                p.pilot ? getEvalConfig().pilotTimeoutSeconds * 1000 : 30_000,
              ),
            }
            try {
              const generated = deps.personalGenerate
                ? await deps.personalGenerate({ provider, model: arm.model }, request, options)
                : await client.generate(request, options)
              return { result: generated }
            } catch (err) {
              detail = reportFailure(job, 'personal', err)
              return evalPilotFailure(err, options.signal)
            }
          }
        } else {
          const request = await prepareEvalDecision(
            prompt.prompt,
            snapshot,
            prompt.community_prompt,
            primitive,
          )
          if (keyId === null)
            dispatch = async () => {
              if (arm.provider === 'gemini') {
                await assertGeminiEnabled()
                if (p.pilot)
                  return (deps.decide ?? runEvalDecision)(arm.model, request, {
                    timeoutMs: getEvalConfig().pilotTimeoutSeconds * 1000,
                    fetch: deps.decisionFetch,
                  })
              }
              return (deps.decide ?? runEvalDecision)(arm.model, request)
            }
          else {
            const provider = openRouterDecision(arm.model) ? 'openrouter' : arm.provider
            assert(
              provider !== 'typesafe' && provider !== 'anthropic',
              403,
              'Invalid classifier key',
            )
            dispatch = async () => {
              assert(moderatorEvalsEnabled(), 404, 'Personal eval keys unavailable')
              const apiKey = await claimPersonalCall(job, keyId, provider)
              if (apiKey === undefined) return undefined
              try {
                return await runEvalDecision(arm.model, request, {
                  apiKey,
                  fetch: deps.decisionFetch,
                  timeoutMs: p.pilot ? getEvalConfig().pilotTimeoutSeconds * 1000 : 30_000,
                })
              } catch (err) {
                detail = reportFailure(job, 'personal', err)
                return evalPilotFailure(err)
              }
            }
          }
        }
      } catch (err) {
        if (!(err instanceof TypeError || err instanceof RangeError)) throw err
        result = { error: 'invalid_output' }
      }
      if (dispatch) {
        capped =
          p.keyId === null &&
          Boolean(await (deps.checkCap ?? assertDailySpendCapNotBreached)('eval'))
        if (!capped) {
          if (p.keyId === null) {
            p.phase = 'submitting'
            // no-mistakes-disable-next-line query-reached-per-item: fence each physical Decisions call against replay before any spend
            if (!(await checkpointEvalJob(job, 600))) return false
          }
          try {
            const response = await dispatch()
            if (!response) return false
            result = response
          } catch (err) {
            if (p.keyId !== null) throw err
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
        byo: p.keyId !== null,
        primitive,
        bounds,
        result,
        detail,
      },
      deps.recordUsage,
    )
    if (!attempt) return false
    countGrade(grades, snapshot.id, attempt.passed)
    if (capped) attempt.error_kind = 'spend_cap'
  }
  /* oxlint-enable no-await-in-loop */
  return true
}
