import { advanceRound, closeRefusedJob, loadCases, publish } from './history.mts'
import type { submitJsonBatch, pollJsonBatch } from '@modules/model-providers/batch'
import {
  createJsonProvider,
  type generateJson,
  type JsonBatchResult,
  type ModelSelection,
} from '@modules/model-providers'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { authorizeEvalSet } from '@services/evals/authorization'
import { claimEvalJob, checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { reportFailure, reconcileRefusal, unavailableReceipt } from './failures.mts'
import assert from 'http-assert'
import { nextStep, planRequests } from './rounds.mts'
import { loadPrompts } from './admission.mts'
import { evalPilotFailure, finishEvalAttempt, prepareEvalRequest } from './execution.mts'

import { scoreDecisions, type DecisionDependencies } from './synchronous.mts'

type Dependencies = DecisionDependencies & {
  resolveKey?: (
    actor: string,
    keyId: string,
    provider: ModelSelection['provider'],
  ) => Promise<string>
  submit?: typeof submitJsonBatch<unknown>
  poll?: typeof pollJsonBatch<unknown>
  pilot?: typeof generateJson<unknown>
}

async function advance(job: EvalJob, deps: Dependencies) {
  const p = job.progress
  const actor = job.requested_by_id
  const set = await authorizeEvalSet(actor, job.eval_set_id)
  const arm = p.arms[p.armIndex]!
  const [prompt] = await loadPrompts(set.classifier_id, [arm.prompt_version_id])
  assert(
    prompt && prompt.model === arm.model && prompt.provider === arm.provider,
    409,
    'Eval prompt changed',
  )
  const selection = { provider: prompt.provider, model: prompt.model }
  const cases = await loadCases(job)
  const planned = planRequests(p, cases)
  if (prompt.provider === 'openai') {
    assert(p.keyId === null, 403, 'Eval key unavailable')
    if (await scoreDecisions(job, prompt, planned, deps)) await advanceRound(job, cases)
    return
  }
  const requests = new Map<string, Awaited<ReturnType<typeof prepareEvalRequest>>>()
  const active = new Set(planned.map(item => item.snapshot.id))
  for (const snapshot of cases) {
    if (!active.has(snapshot.id)) continue
    try {
      // oxlint-disable-next-line no-await-in-loop -- render each case once, bounding candidate fan-out
      const request = await prepareEvalRequest(
        prompt.prompt,
        snapshot,
        actor,
        prompt.community_prompt,
      )
      requests.set(snapshot.id, request)
    } catch (err) {
      if (!(err instanceof TypeError || err instanceof RangeError)) throw err
    }
  }
  const items = planned.flatMap(({ id, snapshot }) => {
    const request = requests.get(snapshot.id)
    return request ? [{ id, request }] : []
  })
  const key =
    p.keyId === null ? undefined : await deps.resolveKey?.(actor, p.keyId, prompt.provider)
  assert(p.keyId === null || key, 403, 'Eval key unavailable')
  const provider = createJsonProvider(selection, key)
  let results = new Map<string, JsonBatchResult<unknown>>()
  let failure: ReturnType<typeof reportFailure> | undefined
  if (p.phase === 'polling') {
    const receipt = arm.provider_batch_ids.at(-1)!
    const polled = await (
      deps.poll ? deps.poll(selection, receipt, items, key) : provider.poll(receipt, items)
    ).catch(unavailableReceipt)
    if (polled === null) {
      await checkpointEvalJob(job, 60)
      return
    }
    if (polled === undefined) p.refusal = 'receipt_unavailable'
    else results = polled
    if (p.pending) p.pending[arm.prompt_version_id] = []
  } else if (p.phase === 'ready' && items.length) {
    if (!key && (await (deps.checkCap ?? assertDailySpendCapNotBreached)('eval'))) {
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
      if (nextStep(p, cases)) await checkpointEvalJob(job, 0)
      else await publish(job)
      return
    }
    // A lost response is ambiguous. Fence the paid call first and never resubmit it on replay.
    p.phase = 'submitting'
    if (!(await checkpointEvalJob(job, 600))) return
    try {
      if (!p.pilot) {
        const receipt = await (deps.submit
          ? deps.submit(selection, items, key)
          : provider.submit(items))
        arm.provider_batch_ids.push(receipt)
        p.pending ??= {}
        p.pending[arm.prompt_version_id] = planned.flatMap(({ id, snapshot, ordinal }) =>
          requests.has(snapshot.id) ? [{ id, caseId: snapshot.id, ordinal }] : [],
        )
        p.phase = 'polling'
      } else {
        const item = items[0]!
        results.set(item.id, {
          result: await (deps.pilot
            ? deps.pilot(selection, item.request, { apiKey: key })
            : provider.generate(item.request)),
        })
      }
    } catch (err) {
      failure = reportFailure(job, p.pilot ? 'pilot' : 'submit', err)
      for (const item of items) results.set(item.id, evalPilotFailure(err))
    }
    if (p.phase === 'polling') {
      nextStep(p, cases)
      await checkpointEvalJob(job, job.progress.phase === 'ready' ? 0 : 60)
      return
    }
  }
  /* oxlint-disable no-await-in-loop -- bound usage writes to one connection at a time */
  for (const { snapshot, ordinal, id } of planned) {
    // no-mistakes-disable-next-line query-reached-per-item: each billed response has an independent idempotent usage claim, serialized within the bounded case and attempt limits
    const attempt = await finishEvalAttempt({
      snapshot,
      promptVersionId: arm.prompt_version_id,
      attemptNumber: ordinal,
      communityId: set.community_id,
      byo: key !== undefined,
      threshold: prompt.threshold,
      detail: p.refusal ? { reason: p.refusal } : requests.has(snapshot.id) ? failure : undefined,
      result: results.get(id) ?? {
        error: requests.has(snapshot.id) ? 'provider' : 'invalid_output',
      },
    })
    p.attempts.push(attempt)
  }
  /* oxlint-enable no-await-in-loop */
  return advanceRound(job, cases)
}

export async function processEvalJob(id: string, deps: Dependencies = {}) {
  const job = await claimEvalJob(id)
  if (!job) return
  const p = job.progress
  if (!p.refusal) {
    try {
      assert(!job.timed_out, 408, 'Eval deadline exceeded')
      return await advance(job, deps)
    } catch (err) {
      // Only local admission failures are permanent. SDK and database errors
      // remain retryable and must not be mistaken for an authorization refusal.
      if (!(
        err instanceof Error &&
        'expose' in err &&
        'status' in err &&
        typeof err.status === 'number' &&
        err.status >= 400 &&
        err.status < 500
      ))
        throw err
      p.refusal = err.message
    }
  }
  if (!(await reconcileRefusal(job, deps.poll))) return
  await closeRefusedJob(job)
}
