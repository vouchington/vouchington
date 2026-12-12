import type { submitJsonBatch, pollJsonBatch } from '@modules/model-providers/batch'
import { write } from '@data-stores/psql'
import {
  createJsonProvider,
  type generateJson,
  type JsonBatchResult,
  type ModelSelection,
} from '@modules/model-providers'
import { assertDailySpendCapNotBreached } from '@services/ai-usage/spend-cap-guard'
import { authorizeEvalSet } from '@services/evals/authorization'
import type { getEvalCaseForRun } from '@services/evals/cases'
import { claimEvalJob, checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { recordEvalRun } from '@services/evals/runs'
import assert from 'http-assert'
import { planRequests } from './rounds.mts'
import { loadPrompts } from './admission.mts'
import { evalPilotFailure, finishEvalAttempt, prepareEvalRequest } from './execution.mts'

type Snapshot = Awaited<ReturnType<typeof getEvalCaseForRun>>
type Dependencies = {
  resolveKey?: (
    actor: string,
    keyId: string,
    provider: ModelSelection['provider'],
  ) => Promise<string>
  submit?: typeof submitJsonBatch<unknown>
  poll?: typeof pollJsonBatch<unknown>
  pilot?: typeof generateJson<unknown>
  checkCap?: typeof assertDailySpendCapNotBreached
}

async function loadCases(job: EvalJob) {
  const { caseIds, keyId } = job.progress
  const { rows } = await write<Snapshot>(
    `/* loadFrozenEvalCases */
     SELECT id, input_snapshot, candidate_snapshot, expected_labels, priority,
       is_required AS required, source_visibility
     FROM eval_cases WHERE eval_set_id = $1 AND id = ANY($2::uuid[])
       AND ($3::boolean OR source_visibility IN ('custom','public'))
     ORDER BY id LIMIT $4`,
    [job.eval_set_id, caseIds, keyId === null, caseIds.length],
  )
  assert(rows.length === caseIds.length, 403, 'Eval cases unavailable')
  return rows
}

async function publish(job: EvalJob) {
  const { attempts, arms, keyId, planned } = job.progress
  await recordEvalRun(
    job.requested_by_id,
    {
      eval_set_id: job.eval_set_id,
      arms,
      byo_key_id: keyId,
      attempts_per_arm: planned,
      agent_cost_microunits: attempts.reduce((sum, a) => sum + a.cost_microunits, 0),
      judge_cost_microunits: 0,
      status: attempts.some(a => a.error_kind !== null) ? 'failed' : 'completed',
    },
    attempts,
    job,
  )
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
  const requests = new Map<string, Awaited<ReturnType<typeof prepareEvalRequest>>>()
  const active = new Set(planned.map(item => item.snapshot.id))
  for (const snapshot of cases) {
    if (!active.has(snapshot.id)) continue
    try {
      // oxlint-disable-next-line no-await-in-loop -- render each case once, bounding candidate fan-out
      requests.set(snapshot.id, await prepareEvalRequest(prompt.prompt, snapshot, actor))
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
  if (p.phase === 'polling') {
    const receipt = arm.provider_batch_ids.at(-1)!
    const polled = await (deps.poll
      ? deps.poll(selection, receipt, items, key)
      : provider.poll(receipt, items))
    if (!polled) {
      await checkpointEvalJob(job, 60)
      return
    }
    results = polled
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
      return publish(job)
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
      for (const item of items) results.set(item.id, evalPilotFailure(err))
    }
    if (p.phase === 'polling') {
      await checkpointEvalJob(job, 60)
      return
    }
  }
  /* oxlint-disable no-await-in-loop -- bound usage writes to one connection at a time */
  for (const { snapshot, ordinal, id } of planned) {
    p.attempts.push(
      // no-mistakes-disable-next-line query-reached-per-item: each billed response has an independent idempotent usage claim, serialized within the bounded case and attempt limits
      await finishEvalAttempt({
        snapshot,
        promptVersionId: arm.prompt_version_id,
        attemptNumber: ordinal,
        communityId: set.community_id,
        byo: key !== undefined,
        threshold: prompt.threshold,
        result: results.get(id) ?? {
          error: requests.has(snapshot.id) ? 'provider' : 'invalid_output',
        },
      }),
    )
  }
  /* oxlint-enable no-await-in-loop */
  p.phase = 'ready'
  if (p.verdictPromptId === arm.prompt_version_id) {
    p.round++
    if (planRequests(p, cases).length) {
      await checkpointEvalJob(job, 0)
      return
    }
  }
  p.round = 1
  p.armIndex++
  if (p.armIndex === p.arms.length) return publish(job)
  await checkpointEvalJob(job, 0)
}

export async function processEvalJob(id: string, deps: Dependencies = {}) {
  const job = await claimEvalJob(id)
  if (job) await advance(job, deps)
}
