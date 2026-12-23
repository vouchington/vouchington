import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { addEvalCase, listEvalAttempts, scoreEvalRun } from '@services/evals'
import {
  setupBatch as setup,
  storyResponse as response,
} from '@voucha/test-helpers/entities/eval-worker'
import { describe, expect, it } from 'vitest'
import { makeEvalDue, retireEvalPrompt } from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { setEvalCaseCandidates } from '../../test-helpers/data-stores/psql/eval-cases.mts'
import { processEvalJob, requestEvalRun } from './index.mts'

describe('admitted eval cases', () => {
  it('isolates invalid keys while grading the rest of the batch', async () => {
    const { id, request, history } = await setup()
    const bad = await addEvalCase(await loadTestEvalActor(id), {
      evalSetId: request.evalSetId,
      source: { kind: 'custom', title: 'bad', body: 'input' },
      priority: 'medium',
      required: true,
      expectedLabels: ['bad'],
      candidates: [{ key: 'bad', title: 'bad', body: 'bad' }],
    })
    await setEvalCaseCandidates(bad, [{ key: 'bad key', title: 'bad', body: 'bad' }])
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    await processEvalJob(job, { checkCap: async () => null, submit: async () => 'valid' })
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, __, items) => new Map(items.map(item => [item.id, { result: response() }])),
    })
    // The required case is still ungraded. Its last attempt also fails locally.
    await processEvalJob(job)
    const { run, attempts } = await history()
    expect(attempts).toHaveLength(2)
    expect(attempts.every(a => a.passed)).toBe(true)
    const invalid = await listEvalAttempts(await loadTestEvalActor(id), {
      evalSetId: request.evalSetId,
      caseId: bad,
      runId: run.id,
      promptVersionId: request.promptVersionIds[0]!,
    })
    expect(invalid.results.map(a => a.error_kind)).toEqual([
      'invalid_output',
      'invalid_output',
      'invalid_output',
    ])
  })

  it.each(['anthropic', 'openai'] as const)(
    'keeps a required %s case open after an ungraded attempt and a pass',
    async provider => {
      const { id, request, history } = await setup(true, provider, true)
      const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
      const checkCap = async () => null
      const pass = { result: response(provider) }
      const fail = {
        result: {
          ...response(provider),
          output: {
            scores: [
              { key: 'a', probability: 0.1 },
              { key: 'none', probability: 0.9 },
            ],
          },
        },
      }
      if (provider === 'openai') {
        const answers = [{ error: 'invalid_output' as const }, pass, fail].values()
        const decide = async () => answers.next().value!
        await processEvalJob(job, { checkCap, decide })
        await processEvalJob(job, { checkCap, decide })
      } else {
        await processEvalJob(job, { checkCap, submit: async () => 'first' })
        await makeEvalDue(job)
        await processEvalJob(job, { poll: async (_, __, items) => new Map([[items[1]!.id, pass]]) })
        await processEvalJob(job, { checkCap, submit: async () => 'second' })
        await makeEvalDue(job)
        await processEvalJob(job, { poll: async (_, __, items) => new Map([[items[0]!.id, fail]]) })
      }
      const { run, attempts } = await history()
      expect(attempts.map(a => a.passed)).toEqual([false, true, null])
      const score = await scoreEvalRun(run, request.promptVersionIds, run.planned_cases, attempts)
      expect(score.verdict).toBe('missed')
    },
  )

  it('scores the admitted roster after cancellation, excluding later additions', async () => {
    const { id, caseId, request, history } = await setup(true)
    const extra = {
      evalSetId: request.evalSetId,
      priority: 'high' as const,
      required: true,
      expectedLabels: ['a'],
      candidates: [{ key: 'a', title: 'Story', body: '' }],
    }
    const unrun = await addEvalCase(await loadTestEvalActor(id), {
      ...extra,
      source: { kind: 'custom', title: 'Unrun', body: 'Frozen' },
    })
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    await addEvalCase(await loadTestEvalActor(id), {
      ...extra,
      source: { kind: 'custom', title: 'Later', body: 'Excluded' },
    })
    await retireEvalPrompt(request.promptVersionIds[0]!)
    await processEvalJob(job)
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(run.planned_cases).toEqual([
      { id: caseId, priority: 'medium', required: false },
      { id: unrun, priority: 'high', required: true },
    ])
    const score = await scoreEvalRun(run, request.promptVersionIds, run.planned_cases, attempts)
    expect(score.arms[0]!.cases).toContainEqual(
      expect.objectContaining({ id: unrun, attempts: 0, verdict: 'undecided' }),
    )
    expect(score.arms[0]!.cases).toHaveLength(2)
  })
})
