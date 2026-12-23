import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import type { runEvalDecision } from './decisions.mts'
import { describe, it, expect, vi } from 'vitest'
import { setup, response } from '@voucha/test-helpers/entities/eval-worker'
import { createEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { evalRunDetail } from '@services/evals/results'
import { processEvalJob, requestEvalRun } from './index.mts'

describe('fixed comparisons', () => {
  it('measures all attempts and grades the requested draft first even when it is newer', async () => {
    const { id, request, history, classifierId } = await setup(false, 'openai')
    const draft = await createEvalPrompt(classifierId, 'openai')
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      promptVersionIds: [draft, ...request.promptVersionIds],
      measureComparison: true,
      attempts: 3,
    })
    const decide = vi.fn<typeof runEvalDecision>(async () => ({ result: response('openai') }))
    const deps = { decide, checkCap: async () => null }
    await processEvalJob(job, deps)
    await processEvalJob(job, deps)
    expect(decide).toHaveBeenCalledTimes(6)
    const { run } = await history()
    expect(run.is_complete_suite).toBe(true)
    const { score } = await evalRunDetail(await loadTestEvalActor(id), request.evalSetId, job)
    expect(score.arms[0]).toMatchObject({ promptVersionId: draft, cases: [{ verdict: 'met' }] })
    expect(score.gap).toMatchObject({ cases: 1, difference: 0 })
  })
})
