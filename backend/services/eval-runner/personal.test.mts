import { createEvalSet } from '@services/evals/sets'
import { listEvalAttempts, listEvalRuns } from '@services/evals'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { createTestUser } from '@voucha/test-helpers'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { sentryCaptureExceptionMock } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { claimEvalJob } from '@services/evals/job-store'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { randomBytes } from 'node:crypto'
import {
  makeEvalDue,
  restrictEvalSource,
  personalProgress,
} from '../../test-helpers/data-stores/psql/eval-runner.mts'
import {
  savePersonalKey,
  listPersonalKeys,
  claimPersonalCall,
  removePersonalKey,
} from '@services/evals/provider-keys'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setup, response } from '@voucha/test-helpers/entities/eval-worker'
import { deleteUser } from '../users/delete.mts'
import type { Dependencies } from './dispatch.mts'
import { describe, it, expect, onTestFinished, vi } from 'vitest'
import { addEvalCaseWithTopics, processEvalJob, requestEvalRun } from './index.mts'

async function personal(provider: 'gemini' | 'anthropic' | 'openai' = 'gemini') {
  const fixture = await setup(true)
  onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: true }))
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  vi.stubEnv(
    'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
    `test:base64url:${randomBytes(32).toString('base64url')}`,
  )
  const key = randomBytes(32).toString('hex')
  const saved = await savePersonalKey(fixture.id, provider, key, async () => true)
  return {
    ...fixture,
    key,
    run: { ...fixture.request, byoKeyId: saved.id, pilotCaseId: fixture.caseId },
  }
}

describe('personal eval admission', () => {
  it('completes every personal topic attempt after two passes with room for all IDs', async () => {
    const { id, run, classifierId, request } = await personal('anthropic')
    const evalSetId = await createEvalSet(id, {
      classifierId,
      communityId: null,
      graderKind: 'topics',
    })
    onTestFinished(async () => {
      await removeEvalSet(evalSetId)
    })
    const candidates = Array.from({ length: 40 }, (_, i) => ({
      key: String(i).padStart(128, 'a'),
      title: String(i),
      body: '',
    }))
    const expectedLabels = candidates.map(c => c.key)
    const caseId = await addEvalCaseWithTopics(id, {
      evalSetId,
      source: { kind: 'custom', title: 'Example', body: '' },
      expectedLabels,
      candidates,
      priority: 'medium',
      required: false,
    })
    const job = await requestEvalRun(id, {
      ...request,
      evalSetId,
      attempts: 3,
      byoKeyId: run.byoKeyId,
    })
    const personalGenerate = vi.fn<NonNullable<Dependencies['personalGenerate']>>(async () => ({
      ...response(),
      output: { topic_ids: expectedLabels },
    }))
    await processEvalJob(job, { personalGenerate })
    expect(personalGenerate.mock.calls[0]![1].maxOutputTokens).toBeGreaterThan(4096)
    const {
      results: [saved],
    } = await listEvalRuns(id, evalSetId)
    const { results } = await listEvalAttempts(id, {
      evalSetId,
      caseId,
      runId: saved!.id,
      promptVersionId: request.promptVersionIds[0]!,
    })
    expect(results.map(a => a.passed)).toEqual([true, true, true])
  })
  it('cannot restore a credential after account deletion during validation', async () => {
    const { id, admin, key } = await personal()
    const other = await createTestUser()
    const retained = await savePersonalKey(
      other.id,
      'gemini',
      randomBytes(32).toString('hex'),
      async () => true,
    )
    await expect(
      savePersonalKey(id, 'openai', key, async () => {
        await deleteUser(admin, admin)
        return true
      }),
    ).rejects.toMatchObject({ code: '23514' })
    expect(await listPersonalKeys(id)).toEqual([])
    expect(await listPersonalKeys(other.id)).toEqual([retained])
  })

  it('does not fence a stale claim or a revoked credential', async () => {
    const { id, run } = await personal()
    const job = await requestEvalRun(id, run)
    const before = await personalProgress(job)
    expect(before[0].progress).not.toHaveProperty('keyId')
    expect(before[0].progress).not.toHaveProperty('pilot')
    const claim = (await claimEvalJob(job))!
    expect(claim.progress).toMatchObject({ pilot: true, keyId: run.byoKeyId })
    await expect(
      claimPersonalCall({ ...claim, revision: claim.revision + 1 }, run.byoKeyId, 'gemini'),
    ).resolves.toBeUndefined()
    await removePersonalKey(id, run.byoKeyId)
    await expect(claimPersonalCall(claim, run.byoKeyId, 'gemini')).rejects.toMatchObject({
      status: 403,
    })
    expect(await personalProgress(job)).toEqual(before)
    await makeEvalDue(job)
    expect((await claimEvalJob(job))?.progress.keyId).toBe(run.byoKeyId)
  })
  it.each(['private', 'restricted'])('rejects %s cases before enqueue', async visibility => {
    const { id, run, caseId, postId } = await personal()
    await restrictEvalSource(caseId, postId, visibility)
    await expect(requestEvalRun(id, run)).rejects.toMatchObject({ status: 403 })
  })
  it.each(['openai', 'anthropic'] as const)(
    'bills all three %s attempts as personal usage',
    async provider => {
      const { id, run, request, history } = await personal(provider)
      const job = await requestEvalRun(id, { ...request, attempts: 3, byoKeyId: run.byoKeyId })
      const recordUsage = vi
        .fn<NonNullable<Dependencies['recordUsage']>>()
        .mockResolvedValue(undefined)
      const deps = {
        personalGenerate: async () => ({
          ...response(provider),
          output: {
            scores: [{ key: 'a', probability: recordUsage.mock.calls.length === 1 ? 0.1 : 0.9 }],
          },
        }),
        recordUsage,
      }
      await processEvalJob(job, deps)
      await makeEvalDue(job)
      await processEvalJob(job, deps)
      expect(recordUsage.mock.calls.map(([bill]) => bill.agentSlug)).toEqual([
        'eval-byo',
        'eval-byo',
        'eval-byo',
      ])
      expect((await history()).attempts).toHaveLength(3)
    },
  )
  it('dispatches the saved key in the Gemini header and treats rejection as a user error', async () => {
    const { id, run, key, history } = await personal()
    const job = await requestEvalRun(id, run)
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    fixture.agent
      .get('https://generativelanguage.googleapis.com')
      .intercept({
        method: 'POST',
        path: '/v1beta/models/gemini-3.5-flash:generateContent',
        headers: { 'x-goog-api-key': key },
      })
      .reply(403, { error: { message: 'denied' } })
    sentryCaptureExceptionMock.mockClear()
    await fixture.run(() => processEvalJob(job))
    fixture.agent.assertNoPendingInterceptors()
    expect((await history()).run.status).toBe('failed')
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })
  it('keeps provider errors and credentials out of progress and history', async () => {
    const { id, run, key, history } = await personal()
    const job = await requestEvalRun(id, run)
    const progress = await personalProgress(job)
    expect(JSON.stringify(progress)).not.toContain(key)
    const checkCap = vi.fn<() => Promise<null>>(async () => null)
    sentryCaptureExceptionMock.mockClear()
    const generate = vi.fn<() => Promise<never>>(async () => {
      throw new Error(key)
    })
    await processEvalJob(job, { personalGenerate: generate, checkCap })
    expect(generate).toHaveBeenCalledTimes(1)
    expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Eval personal failed (unknown)' }),
      expect.objectContaining({
        extra: expect.objectContaining({ stage: 'personal', jobId: job }),
      }),
    )
    expect(JSON.stringify(sentryCaptureExceptionMock.mock.calls)).not.toContain(key)
    expect(sentryCaptureExceptionMock.mock.calls.flat().map(String).join(' ')).not.toContain(key)
    expect(checkCap).not.toHaveBeenCalled()
    const results = await history()
    expect(JSON.stringify(results)).not.toContain(key)
    expect(results.run.arms).toMatchObject([{ provider: 'gemini', model: 'gemini-3.5-flash' }])
  })
})
