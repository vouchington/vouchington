import { dispatch, type Dependencies } from './dispatch.mts'
import type { JsonBatchResult } from '@modules/model-providers'
import { recoverVertexReceipt, evalProvider } from './provider.mts'
import { evalSelection, evalKeyProvider } from '@services/evals/provider-keys'
import {
  checkpointImmediateStep,
  advanceRound,
  closeRefusedJob,
  loadCases,
  publish,
} from './history.mts'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { authorizeEvalSet } from '@services/evals/authorization'
import { claimEvalJob, checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import {
  type reportFailure,
  reconcileRefusal,
  unavailableReceipt,
  isAdmissionFailure,
} from './failures.mts'
import assert from 'http-assert'
import { nextStep, planRequests } from './rounds.mts'
import { loadPrompts } from '@services/evals/admission-classifiers'
import { classifierEvalContext, prepareBatchItems } from './execution.mts'
import { handleStoryPostJudge } from './story-post-judge.mts'
import { loadActiveJudgePrompt } from './story-post-requests.mts'

import { collectBatchUsage, flushUsage, saveBatchAttemptResult } from './usage.mts'
import { scoreDecisions } from './synchronous.mts'

async function advance(job: EvalJob, deps: Dependencies) {
  const p = job.progress
  const actor = job.requested_by_id
  const set = await authorizeEvalSet(actor, job.eval_set_id)
  const arm = p.arms[p.armIndex]!
  const [prompt] = await loadPrompts(set.classifier_id, [arm.prompt_version_id])
  assert(prompt, 409, 'Eval prompt unavailable')
  const key = p.keyId === null ? undefined : evalKeyProvider(arm)
  assert(key !== 'typesafe', 409, 'Invalid eval credential')
  const expected = evalSelection(set.grader_kind, prompt.provider, prompt.model, key)
  assert(
    expected.model === arm.model && expected.provider === arm.provider,
    409,
    'Eval prompt changed',
  )
  const judgePrompt = await loadActiveJudgePrompt(p.judge)
  const cases = await loadCases(job)
  if (await handleStoryPostJudge(job, cases, deps, judgePrompt)) return
  if (p.pilot && p.attempts.length) return publish(job)
  const planned = planRequests(p, cases)
  if (set.grader_kind === 'classifier' || p.keyId !== null || arm.is_production_equivalent) {
    if (await scoreDecisions(job, prompt, planned, deps)) await advanceRound(job, cases)
    return
  }
  assert(prompt.provider !== 'typesafe', 400, 'Unsupported batch provider')
  const selection = { provider: prompt.provider, model: prompt.model }
  const { requests, items } = await prepareBatchItems(prompt, actor, cases, planned)
  let results = new Map<string, JsonBatchResult<unknown>>()
  let failure: ReturnType<typeof reportFailure> | undefined
  if (p.phase === 'polling') {
    const receipt = arm.provider_batch_ids.at(-1)!
    const polled = await (
      deps.poll
        ? deps.poll(selection, receipt, items)
        : evalProvider(job, arm, selection).poll(receipt, items)
    ).catch(unavailableReceipt)
    if (polled === null) {
      await checkpointEvalJob(job, 60)
      return
    }
    if (polled === undefined) p.refusal = 'receipt_unavailable'
    else results = polled
    if (p.pending) p.pending[arm.prompt_version_id] = []
  } else if (p.phase === 'ready' && items.length) {
    if (await (deps.checkCap ?? assertDailySpendCapNotBreached)('eval')) {
      for (const { snapshot, ordinal } of planned)
        p.attempts.push({
          prompt_version_id: arm.prompt_version_id,
          eval_case_id: snapshot.id,
          attempt_number: ordinal,
          cost_microunits: 0,
          passed: null,
          error_kind: 'spend_cap',
          raw_output: null,
          candidate_scores: {},
          grader_detail: null,
        })
      // Reconcile any already submitted arms before closing a capped comparison.
      const next = nextStep(p, cases)
      if (next) await checkpointImmediateStep({ ...job, progress: next })
      else await publish(job)
      return
    }
    const dispatched = await dispatch(job, deps, selection, { items, requests }, planned, results)
    if (dispatched === null) return
    failure = dispatched
    if (arm.provider_batch_ids.length === p.round) {
      const progress = nextStep(p, cases) ?? p
      if (progress.phase === 'ready') await checkpointImmediateStep({ ...job, progress })
      else await checkpointEvalJob({ ...job, progress }, 60)
      return
    }
  }
  const { primitive, bounds } = classifierEvalContext(arm, prompt)
  const record = p.pilot ? deps.recordUsage : collectBatchUsage(job)
  /* oxlint-disable no-await-in-loop -- bound usage writes to one connection at a time */
  for (const { snapshot, ordinal, id } of planned) {
    const entryResult: JsonBatchResult<unknown> = results.get(id) ?? {
      error: requests.has(snapshot.id) ? 'provider' : 'invalid_output',
    }
    // no-mistakes-disable-next-line query-reached-per-item: a pilot must checkpoint its paid attempt before publication
    const saved = await saveBatchAttemptResult(
      job,
      {
        snapshot,
        promptVersionId: arm.prompt_version_id,
        attemptNumber: ordinal,
        communityId: set.community_id,
        byo: false,
        primitive,
        bounds,
        detail: p.refusal ? { reason: p.refusal } : requests.has(snapshot.id) ? failure : undefined,
        result: entryResult,
      },
      record,
    )
    if (!saved) return
  }
  /* oxlint-enable no-await-in-loop */
  if (!p.pilot) {
    p.phase = p.pendingJudge?.length ? 'judging' : 'graded'
    if (!(await checkpointEvalJob(job, 600))) return
    if (!(await flushUsage(job, deps.recordUsage))) return
  }
  if (await handleStoryPostJudge(job, cases, deps, judgePrompt, true)) return
  return advanceRound(job, cases)
}

export async function processEvalJob(id: string, deps: Dependencies = {}) {
  const job = await claimEvalJob(id)
  if (!job) return
  const p = job.progress
  if (!(await flushUsage(job, deps.recordUsage))) return
  if (!(await recoverVertexReceipt(job))) return
  if (!p.refusal) {
    try {
      assert(!job.timed_out, 408, 'Eval deadline exceeded')
      return await advance(job, deps)
    } catch (err) {
      // Only local admission failures are permanent. SDK and database errors
      // remain retryable and must not be mistaken for an authorization refusal.
      if (p.pendingUsage || !isAdmissionFailure(err)) throw err
      p.refusal = err.message
    }
  }
  if (!(await reconcileRefusal(job, deps.poll))) return
  await closeRefusedJob(job)
}
