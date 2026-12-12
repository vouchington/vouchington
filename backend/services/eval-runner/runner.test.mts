import { randomUUID } from 'node:crypto'
import { evalConfig } from '@services/evals/config'
import { addEvalCase, createEvalSet, listEvalRuns, listEvalAttempts } from '@services/evals'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { createClassifierFixture } from '../../test-helpers/data-stores/psql/classifiers.mts'
import {
  createEvalPrompt,
  makeEvalDue,
  productionEffects,
} from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { createTestUser } from '../../test-helpers/entities/users.mts'
import { requestEvalRun, processEvalJob } from './index.mts'

async function setup() {
  onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { admin_enabled: true }))
  const { id } = await createTestUser({ administrator: true })
  const { classifierId, postId } = await createClassifierFixture()
  const promptVersionId = await createEvalPrompt(classifierId)
  const evalSetId = await createEvalSet(id, {
    classifierId,
    communityId: null,
    graderKind: 'classifier',
  })
  const caseId = await addEvalCase(id, {
    evalSetId,
    source: { kind: 'post', id: postId },
    priority: 'medium',
    required: true,
    expectedLabels: ['a'],
    candidates: [{ key: 'a', title: 'Frozen topic', body: 'original text' }],
  })
  const request = { evalSetId, promptVersionIds: [promptVersionId] }
  async function history() {
    const { results } = await listEvalRuns(id, evalSetId)
    expect(results).toHaveLength(1)
    const run = results[0]!
    const attempts = await listEvalAttempts(id, {
      evalSetId,
      runId: run.id,
      promptVersionId,
      caseId,
    })
    return { run, attempts: attempts.results }
  }
  return { id, postId, caseId, request, history }
}

function response() {
  return {
    provider: 'openai',
    transport: 'direct',
    model: 'gpt-6-luna',
    responseId: randomUUID(),
    serviceTier: 'default',
    usage: {
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      reasoningOutputTokens: 0,
    },
    output: { scores: [{ key: 'a', probability: 0.9 }] },
  }
}

describe('eval worker', () => {
  it('runs one pilot from frozen candidates and leaves production untouched on replay', async () => {
    const { id, postId, caseId, request, history } = await setup()
    const before = await productionEffects(postId)
    const job = await requestEvalRun(id, { ...request, pilotCaseId: caseId })
    const pilot = vi.fn<() => Promise<ReturnType<typeof response>>>(async () => response())
    await processEvalJob(job, { pilot, checkCap: async () => null })
    await processEvalJob(job, { pilot })
    expect(pilot).toHaveBeenCalledExactlyOnceWith(
      { provider: 'openai', model: 'gpt-6-luna' },
      expect.objectContaining({ input: expect.stringContaining('Frozen topic') }),
      expect.anything(),
    )
    const { run, attempts } = await history()
    expect(run.status).toBe('completed')
    expect(attempts).toMatchObject([{ passed: true, candidate_scores: { a: 0.9 } }])
    expect(await productionEffects(postId)).toEqual(before)
  })

  it('records cap refusal without calling the provider', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(id, { ...request, attempts: 3, measurement: { kind: 'rate' } })
    const submit = vi.fn<() => Promise<string>>(async () => 'unexpected')
    await processEvalJob(job, {
      submit,
      checkCap: async () => ({
        reason: 'cap_exceeded',
        totalMicrounits: 2,
        dailyCapMicrounits: 1,
        day: '2026-10-10',
      }),
    })
    expect(submit).not.toHaveBeenCalled()
    const { run, attempts } = await history()
    expect(run.status).toBe('failed')
    expect(attempts).toHaveLength(3)
    expect(attempts.every(a => a.error_kind === 'spend_cap')).toBe(true)
  })

  it('recovers a pending batch and preserves successes alongside a missing result', async () => {
    const { id, request, history, postId } = await setup()
    const before = await productionEffects(postId)
    const job = await requestEvalRun(id, { ...request, attempts: 3, measurement: { kind: 'rate' } })
    const keys: string[] = []
    await processEvalJob(job, {
      checkCap: async () => null,
      submit: async (_, items) => {
        keys.push(...items.map(item => item.id))
        return 'batch-1'
      },
    })
    expect(new Set(keys).size).toBe(3)
    await makeEvalDue(job)
    await processEvalJob(job, { poll: async () => null })
    expect((await listEvalRuns(id, request.evalSetId)).results).toEqual([])
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, receipt) => {
        expect(receipt).toBe('batch-1')
        return new Map([keys[2]!, keys[0]!].map(key => [key, { result: response() }]))
      },
    })
    const { run, attempts } = await history()
    expect(run.status).toBe('failed')
    expect(run.arms[0]?.provider_batch_ids).toEqual(['batch-1'])
    expect(attempts).toMatchObject([
      { attempt_number: 3, passed: true },
      { attempt_number: 2, error_kind: 'provider' },
      { attempt_number: 1, passed: true },
    ])
    expect(await productionEffects(postId)).toEqual(before)
  })

  it('stops a medium verdict at two passes without adding a third observation', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(id, {
      ...request,
      attempts: 3,
      measurement: { kind: 'verdict', promptVersionId: request.promptVersionIds[0]! },
    })
    async function round(receipt: string) {
      await processEvalJob(job, { checkCap: async () => null, submit: async () => receipt })
      await makeEvalDue(job)
      await processEvalJob(job, {
        poll: async (_, batch, items) => {
          expect(batch).toBe(receipt)
          expect(items).toHaveLength(1)
          return new Map([[items[0]!.id, { result: response() }]])
        },
      })
    }
    await round('first')
    await round('second')
    const { run, attempts } = await history()
    expect(run.status).toBe('completed')
    expect(run.attempts_per_arm).toBe(3)
    expect(attempts).toHaveLength(2)
  })
})
