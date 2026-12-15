import type { EvalJob } from '@services/evals/job-store'
import type { planRequests } from './rounds.mts'
import type { AttemptInput } from './execution.mts'
import {
  evaluateStoryPostDeterministic,
  type StoryPostDeterministicResult,
} from './story-post-deterministic.mts'
import {
  savePendingJudgeAttempt,
  saveRunnerAttempt,
  collectBatchUsage,
  checkpointGradedBatch,
  type UsageWriter,
} from './usage.mts'

async function saveBatchAttemptResult(job: EvalJob, input: AttemptInput, record?: UsageWriter) {
  let runnerResult = input.result
  if (input.snapshot.grader_kind === 'story_post' && 'result' in input.result) {
    let deterministic: StoryPostDeterministicResult | undefined
    try {
      deterministic = evaluateStoryPostDeterministic(input.snapshot, input.result.result.output)
    } catch (err) {
      if (!(err instanceof TypeError || err instanceof RangeError)) throw err
      runnerResult = { error: 'invalid_output', billed: input.result.result }
    }
    if (deterministic?.passed) {
      return savePendingJudgeAttempt(
        job,
        {
          snapshot: input.snapshot,
          promptVersionId: input.promptVersionId,
          attemptNumber: input.attemptNumber,
          communityId: input.communityId,
          deterministic,
          billed: { ...input.result.result, output: deterministic.output },
        },
        record,
      )
    }
  }
  return Boolean(await saveRunnerAttempt(job, { ...input, result: runnerResult }, record))
}

export async function saveCompletedReceipt(
  job: EvalJob,
  planned: ReturnType<typeof planRequests>,
  {
    requests,
    results,
    failure,
    primitive,
    bounds,
  }: {
    requests: ReadonlyMap<string, unknown>
    results: ReadonlyMap<string, AttemptInput['result']>
    failure?: AttemptInput['detail']
  } & Pick<AttemptInput, 'primitive' | 'bounds'>,
  writer?: UsageWriter,
) {
  const p = job.progress
  const arm = p.arms[p.armIndex]!
  const record = p.pilot ? writer : collectBatchUsage(job)
  /* oxlint-disable no-await-in-loop -- bound usage writes to one connection at a time */
  for (const { snapshot, ordinal, id } of planned) {
    const entryResult: AttemptInput['result'] = results.get(id) ?? {
      error: requests.has(snapshot.id) ? 'provider' : 'invalid_output',
    }
    // no-mistakes-disable-next-line query-reached-per-item: a pilot must checkpoint its paid attempt before publication
    const saved = await saveBatchAttemptResult(
      job,
      {
        snapshot,
        promptVersionId: arm.prompt_version_id,
        attemptNumber: ordinal,
        communityId: job.community_id,
        byo: false,
        primitive,
        bounds,
        detail: p.refusal ? { reason: p.refusal } : requests.has(snapshot.id) ? failure : undefined,
        result: entryResult,
      },
      record,
    )
    if (!saved) return false
  }
  /* oxlint-enable no-await-in-loop */
  if (p.pilot) return true
  return checkpointGradedBatch(job, writer)
}
