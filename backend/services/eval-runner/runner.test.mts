import { loadTestEvalActor } from '@voucha/test-helpers/entities/eval-actor'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { evalConfig } from '@services/evals/config'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { claimEvalJob } from '@services/evals/job-store'
import { loadCases } from './history.mts'
import type { Dependencies } from './dispatch.mts'
import { randomUUID } from 'node:crypto'
import { addEvalCase, listEvalRuns, listEvalAttempts } from '@services/evals'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  createEvalPrompt,
  makeEvalDue,
  retireEvalPrompt,
} from '../../test-helpers/data-stores/psql/eval-runner.mts'
import { requestEvalRun, processEvalJob } from './index.mts'
import {
  setupBatch as setup,
  storyResponse as response,
} from '@voucha/test-helpers/entities/eval-worker'
describe('eval worker', () => {
  it('excludes frozen cases when rollout stops after claim', async () => {
    const { id, caseId, request } = await setup()
    const job = await claimEvalJob(
      await requestEvalRun(await loadTestEvalActor(id), { ...request, pilotCaseId: caseId }),
    )
    expect(job).toBeDefined()
    await expect(loadCases(job!)).resolves.toMatchObject([{ id: caseId }])
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled: false }))
    await expect(loadCases(job!)).rejects.toMatchObject({ status: 403 })
  })

  it('runs one pilot from frozen candidates on replay', async () => {
    const { id, caseId, request, history } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    const pilot = vi.fn<() => Promise<ReturnType<typeof response>>>(async () => response())
    await processEvalJob(job, { pilot, checkCap: async () => null })
    await processEvalJob(job, { pilot })
    expect(pilot).toHaveBeenCalledExactlyOnceWith(
      { provider: 'anthropic', model: 'claude-haiku-5-5' },
      expect.anything(),
      expect.anything(),
    )
    const { run, attempts } = await history()
    expect(run.status).toBe('completed')
    expect(attempts).toMatchObject([{ passed: true, candidate_scores: { a: 0.9 } }])
  })

  it.each(['anthropic', 'gemini'] as const)(
    'records cap refusal without calling %s',
    async provider => {
      const { id, request, history } = await setup(false, provider)
      const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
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
      expect(attempts).toHaveLength(2)
      expect(attempts.every(a => a.error_kind === 'spend_cap')).toBe(true)
    },
  )

  it('recovers a pending batch and preserves successes alongside a missing result', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    const submit = vi.fn<NonNullable<Dependencies['submit']>>(async () => 'batch-1')
    await processEvalJob(job, { checkCap: async () => null, submit })
    const keys = submit.mock.calls.flatMap(([, items]) => items.map(item => item.id))
    expect(new Set(keys).size).toBe(2)
    await makeEvalDue(job)
    await processEvalJob(job, { poll: async () => null })
    expect((await listEvalRuns(await loadTestEvalActor(id), request.evalSetId)).results).toEqual([])
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, receipt) => {
        expect(receipt).toBe('batch-1')
        return new Map([[keys[0]!, { result: response() }]])
      },
    })
    await processEvalJob(job, {
      checkCap: async () => null,
      submit: async (_, items) => {
        expect(items).toHaveLength(1)
        return 'batch-2'
      },
    })
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, batch, items) => {
        expect(batch).toBe('batch-2')
        return new Map([[items[0]!.id, { result: response() }]])
      },
    })
    const { run, attempts } = await history()
    expect(run.status).toBe('failed')
    expect(run.arms[0]?.provider_batch_ids).toEqual(['batch-1', 'batch-2'])
    expect(attempts).toMatchObject([
      { attempt_number: 3, passed: true },
      { attempt_number: 2, error_kind: 'provider' },
      { attempt_number: 1, passed: true },
    ])
  })

  it('stops a medium verdict at two passes without adding a third observation', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    async function round(receipt: string) {
      await processEvalJob(job, { checkCap: async () => null, submit: async () => receipt })
      await makeEvalDue(job)
      await processEvalJob(job, {
        poll: async (_, batch, items) => {
          expect(batch).toBe(receipt)
          expect(items).toHaveLength(2)
          return new Map(items.map(item => [item.id, { result: response() }]))
        },
      })
    }
    await round('first')
    const { run, attempts } = await history()
    expect(run.status).toBe('completed')
    expect(run.attempts_per_arm).toBe(3)
    expect(attempts).toHaveLength(2)
  })

  it('rejects a personal key when moderator evals are disabled', async () => {
    const { id, caseId, request } = await setup(true)
    await moderatorEvalsConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: false }))
    await expect(
      requestEvalRun(await loadTestEvalActor(id), {
        ...request,
        pilotCaseId: caseId,
        byoKeyId: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('records provider status without persisting sensitive exception text', async () => {
    const { id, caseId, request, history } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      pilotCaseId: caseId,
    })
    await processEvalJob(job, {
      checkCap: async () => null,
      pilot: async () => {
        const err: Error & { status?: number } = new Error('private fixture')
        err.status = 401
        throw err
      },
    })
    const { attempts } = await history()
    expect(attempts).toMatchObject([
      { error_kind: 'provider', grader_detail: { stage: 'pilot', status: 401, jobId: job } },
    ])
    expect(JSON.stringify(attempts)).not.toContain('private fixture')
  })

  it('closes a refused job without submitting new work', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 3 })
    await retireEvalPrompt(request.promptVersionIds[0]!)
    const submit = vi.fn<() => Promise<string>>(async () => 'unexpected')
    await processEvalJob(job, { submit })
    expect(submit).not.toHaveBeenCalled()
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(attempts).toMatchObject([
      { error_kind: 'cancelled', grader_detail: { reason: expect.any(String) } },
    ])
  })

  it('reconciles a paid batch after prompt retirement without exposing output or sending more work', async () => {
    const { id, request, history } = await setup()
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 5 })
    await processEvalJob(job, { checkCap: async () => null, submit: async () => 'paid' })
    await retireEvalPrompt(request.promptVersionIds[0]!)
    await makeEvalDue(job)
    await processEvalJob(job, { poll: async () => null })
    await makeEvalDue(job)
    await processEvalJob(job, {
      poll: async (_, batch, items) => {
        expect(batch).toBe('paid')
        return new Map(items.map(item => [item.id, { result: response() }]))
      },
    })
    const { run, attempts } = await history()
    expect(run.status).toBe('cancelled')
    expect(Number(run.agent_cost_microunits)).toBeGreaterThan(0)
    expect(attempts).toHaveLength(2)
    expect(attempts.every(a => a.raw_output === null && a.error_kind === 'cancelled')).toBe(true)
  })

  it('uses a separate receipt per arm and freezes membership at admission', async () => {
    const { id, caseId, request, history, classifierId } = await setup()
    const second = await createEvalPrompt(classifierId)
    const job = await requestEvalRun(await loadTestEvalActor(id), {
      ...request,
      promptVersionIds: [...request.promptVersionIds, second],
      attempts: 3,
    })
    await addEvalCase(await loadTestEvalActor(id), {
      evalSetId: request.evalSetId,
      source: { kind: 'custom', title: 'Later', body: 'Excluded' },
      priority: 'low',
      expectedLabels: ['a'],
      candidates: [{ key: 'a', title: 'Later', body: '' }],
      required: false,
    })
    async function submitArm(receipt: string) {
      const submit = vi.fn<() => Promise<string>>(async () => receipt)
      await processEvalJob(job, { submit, checkCap: async () => null })
      expect(submit).toHaveBeenCalledTimes(1)
    }
    async function deliver(receipt: string) {
      await makeEvalDue(job)
      await processEvalJob(job, {
        poll: async (_, batch, items) => {
          expect(batch).toBe(receipt)
          expect(items.map(item => item.id)).toEqual([1, 2].map(n => `${caseId}_${n}`))
          return new Map(items.map(item => [item.id, { result: response() }]))
        },
      })
    }
    await submitArm('first-arm')
    await submitArm('second-arm')
    await deliver('first-arm')
    await deliver('second-arm')
    const { run, attempts } = await history()
    expect(run.arms.map(arm => arm.provider_batch_ids)).toEqual([['first-arm'], ['second-arm']])
    expect(attempts).toHaveLength(2)
    expect(
      (
        await listEvalAttempts(await loadTestEvalActor(id), {
          evalSetId: request.evalSetId,
          runId: run.id,
          promptVersionId: second,
          caseId,
        })
      ).results,
    ).toHaveLength(2)
  })

  it('packs all remaining repetitions into one final batch for only undecided cases', async () => {
    const { id, caseId, request, history } = await setup()
    const missed = await addEvalCase(await loadTestEvalActor(id), {
      evalSetId: request.evalSetId,
      source: { kind: 'custom', title: 'Critical', body: 'Requires four passes' },
      priority: 'critical',
      expectedLabels: ['none'],
      candidates: [{ key: 'a', title: 'Story', body: '' }],
      required: true,
    })
    const job = await requestEvalRun(await loadTestEvalActor(id), { ...request, attempts: 5 })
    async function round(receipt: string, expected: string[]) {
      await processEvalJob(job, {
        checkCap: async () => null,
        submit: async (_, items) => {
          expect(items.map(item => item.id)).toEqual(expected)
          return receipt
        },
      })
      await makeEvalDue(job)
      await processEvalJob(job, {
        poll: async (_, batch, items) => {
          expect(batch).toBe(receipt)
          return new Map(items.map(item => [item.id, { result: response() }]))
        },
      })
    }
    await round('opening', [`${caseId}_1`, `${caseId}_2`, `${missed}_1`, `${missed}_2`])
    await round('final', [`${caseId}_3`, `${caseId}_4`, `${caseId}_5`])
    const { run, attempts } = await history()
    expect(attempts).toHaveLength(5)
    expect(run.arms[0]?.provider_batch_ids).toEqual(['opening', 'final'])
    expect(
      (
        await listEvalAttempts(await loadTestEvalActor(id), {
          evalSetId: request.evalSetId,
          runId: run.id,
          promptVersionId: request.promptVersionIds[0]!,
          caseId: missed,
        })
      ).results,
    ).toHaveLength(2)
  })
})
