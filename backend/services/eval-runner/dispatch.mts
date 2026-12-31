import { UnconfirmedVertexSubmission } from '@services/embeddings-batch/gemini-text'
import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { getEvalConfig } from '@services/evals/config'
import type { submitJsonBatch, pollJsonBatch } from '@modules/model-providers/batch'
import type { generateJson, JsonBatchResult, ModelSelection } from '@modules/model-providers'
import { checkpointEvalJob, type EvalJob } from '@services/evals/job-store'
import { evalProvider } from './provider.mts'
import { reportFailure } from './report-failure.mts'
import { evalPilotFailure, type prepareBatchItems } from './execution.mts'
import type { planRequests } from './rounds.mts'
import type { DecisionDependencies } from './synchronous.mts'

export type Dependencies = DecisionDependencies & {
  submit?: typeof submitJsonBatch<unknown>
  poll?: typeof pollJsonBatch<unknown>
  toolTurn?: typeof import('@modules/model-providers/tool-turn').generateToolTurn
  pilot?: typeof generateJson<unknown>
  judge?: typeof generateJson<unknown>
}

export async function dispatch(
  job: EvalJob,
  deps: Dependencies,
  selection: ModelSelection,
  { items, requests }: Awaited<ReturnType<typeof prepareBatchItems>>,
  planned: ReturnType<typeof planRequests>,
  results: Map<string, JsonBatchResult<unknown>>,
) {
  const p = job.progress
  const arm = p.arms[p.armIndex]!
  // A lost response is ambiguous. Fence the paid call first and never resubmit it on replay.
  const entries = planned.flatMap(({ id, snapshot, ordinal }) =>
    requests.has(snapshot.id) ? [{ id, caseId: snapshot.id, ordinal }] : [],
  )
  if (!p.pilot && arm.provider === 'gemini') {
    p.pending ??= {}
    p.pending[arm.prompt_version_id] = entries
  }
  p.phase = 'submitting'
  if (!(await checkpointEvalJob(job, 600))) return null
  const provider = evalProvider(job, arm, selection)
  const signal = p.pilot
    ? AbortSignal.timeout(getEvalConfig().pilotTimeoutSeconds * 1000)
    : undefined
  try {
    if (!p.pilot) {
      const receipt = await (deps.submit ? deps.submit(selection, items) : provider.submit(items))
      arm.provider_batch_ids.push(receipt)
      p.pending ??= {}
      p.pending[arm.prompt_version_id] = entries
      p.phase = 'polling'
    } else {
      if (selection.provider === 'gemini') await assertGeminiEnabled()
      const item = items[0]!
      results.set(item.id, {
        result: await (deps.pilot
          ? deps.pilot(selection, item.request, { signal })
          : provider.generate(item.request, { signal })),
      })
    }
  } catch (err) {
    const failure = reportFailure(job, p.pilot ? 'pilot' : 'submit', err)
    if (err instanceof UnconfirmedVertexSubmission) return null
    if (p.pending) p.pending[arm.prompt_version_id] = []
    for (const item of items) results.set(item.id, evalPilotFailure(err, signal))
    return failure
  }
  return undefined
}
