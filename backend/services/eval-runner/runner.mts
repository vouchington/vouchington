import { getEvalConfig } from '@services/evals/config'
import {
  checkpointImmediateStep,
  advanceRound,
  closeRefusedJob,
  loadCases,
  publish,
} from './history.mts'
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
import {
  reportFailure,
  reconcileRefusal,
  unavailableReceipt,
  isAdmissionFailure,
} from './failures.mts'
import assert from 'http-assert'
import { nextStep, planRequests } from './rounds.mts'
import { loadPrompts } from '@services/evals/admission'
import { evalPilotFailure, prepareBatchItems } from './execution.mts'

import { flushUsage, saveRunnerAttempt } from './usage.mts'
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
  if (p.pilot && p.attempts.length) return publish(job)
  const planned = planRequests(p, cases)
  if (prompt.provider === 'openai') {
    assert(p.keyId === null, 403, 'Eval key unavailable')
    if (await scoreDecisions(job, prompt, planned, deps)) await advanceRound(job, cases)
    return
  }
  const { requests, items } = await prepareBatchItems(prompt, actor, cases, planned)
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
      if (nextStep(p, cases)) await checkpointImmediateStep(job)
      else await publish(job)
      return
    }
    // A lost response is ambiguous. Fence the paid call first and never resubmit it on replay.
    p.phase = 'submitting'
    if (!(await checkpointEvalJob(job, 600))) return
    const signal = p.pilot
      ? AbortSignal.timeout(getEvalConfig().pilotTimeoutSeconds * 1000)
      : undefined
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
            ? deps.pilot(selection, item.request, { apiKey: key, signal })
            : provider.generate(item.request, { signal })),
        })
      }
    } catch (err) {
      failure = reportFailure(job, p.pilot ? 'pilot' : 'submit', err)
      for (const item of items) results.set(item.id, evalPilotFailure(err, signal))
    }
    if (p.phase === 'polling') {
      nextStep(p, cases)
      if (job.progress.phase === 'ready') await checkpointImmediateStep(job)
      else await checkpointEvalJob(job, 60)
      return
    }
  }
  /* oxlint-disable no-await-in-loop -- bound usage writes to one connection at a time */
  for (const { snapshot, ordinal, id } of planned) {
    // no-mistakes-disable-next-line query-reached-per-item: each billed response has an independent idempotent usage claim, serialized within the bounded case and attempt limits
    const saved = await saveRunnerAttempt(
      job,
      {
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
      },
      deps.recordUsage,
    )
    if (!saved) return
  }
  /* oxlint-enable no-await-in-loop */
  return advanceRound(job, cases)
}

export async function processEvalJob(id: string, deps: Dependencies = {}) {
  const job = await claimEvalJob(id)
  if (!job) return
  const p = job.progress
  await flushUsage(job, deps.recordUsage)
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
