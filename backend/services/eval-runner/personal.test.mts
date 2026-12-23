import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions/openrouter'
import { loadEvalJobActor as actorOf } from '@services/evals/authorization'
import { storeCredential } from './personal.mts'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { createEvalSet } from '@services/evals/sets'
import { evalConfig } from '@services/evals/config'
import { addEvalCase, listEvalAttempts, listEvalRuns } from '@services/evals'
import { removeEvalSet } from '@voucha/test-helpers/data-stores/psql/eval-runs'
import { createTestUser } from '@voucha/test-helpers'
import {
  makeStructuredDecisionResponse,
  makeOpenAIStructuredDecisionBody,
} from '@voucha/test-helpers/structured-decisions-fixtures'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import { sentryCaptureExceptionMock } from '../../test-helpers/vitest.setup.sentry-mock.mts'
import { claimEvalJob } from '@services/evals/job-store'
import { moderatorEvalsConfig } from '@services/evals/moderator-evals-config'
import { randomBytes } from 'node:crypto'
import {
  createEvalPrompt,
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
import type { Dependencies } from './dispatch.mts'
import { describe, it, expect, onTestFinished, vi } from 'vitest'
import { addEvalCaseWithTopics, processEvalJob, requestEvalRun } from './index.mts'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
async function personal(provider: 'openrouter' | 'gemini' | 'anthropic' | 'openai' = 'gemini') {
  const fixture = await setup(true, provider === 'gemini' ? 'gemini' : 'openai')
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

const runFor = async (id: string, input: Parameters<typeof requestEvalRun>[1]) =>
  requestEvalRun(await actorOf(id), input)

describe('personal eval admission', () => {
  it.each(['openai', 'gemini'] as const)(
    'rejects a mismatched %s key before enqueue',
    async provider => {
      const { id, run, classifierId } = await personal(provider)
      const prompt = await createEvalPrompt(
        classifierId,
        provider === 'openai' ? 'gemini' : 'openai',
      )
      await expect(runFor(id, { ...run, promptVersionIds: [prompt] })).rejects.toMatchObject({
        status: 400,
        message: 'Key provider must match the selected prompt version',
      })
      expect((await listEvalRuns(await actorOf(id), run.evalSetId)).results).toEqual([])
    },
  )
  it('completes every personal topic attempt after two passes with room for all IDs', async () => {
    const { id, run, classifierId, request } = await personal('anthropic')
    const evalSetId = await createEvalSet(await actorOf(id), {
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
    const caseId = await addEvalCaseWithTopics(await actorOf(id), {
      evalSetId,
      source: { kind: 'custom', title: 'Example', body: '' },
      expectedLabels,
      candidates,
      priority: 'medium',
      required: false,
    })
    const job = await runFor(id, {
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
    } = await listEvalRuns(await actorOf(id), evalSetId)
    const { results } = await listEvalAttempts(await actorOf(id), {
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
        await deleteUserForTest(admin, admin)
        return true
      }),
    ).rejects.toMatchObject({ code: '23514' })
    expect(await listPersonalKeys(id)).toEqual([])
    expect(await listPersonalKeys(other.id)).toEqual([retained])
  })

  it('does not fence a stale claim or a revoked credential', async () => {
    const { id, run } = await personal()
    const job = await runFor(id, run)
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
  it.each(['restricted', 'private', 'disabled'])(
    'refuses an admitted personal suite when %s before dispatch',
    async reason => {
      const { id, request, run, caseId, postId } = await personal()
      const { evalSetId } = request
      const second = await addEvalCase(await actorOf(id), {
        evalSetId,
        source: { kind: 'custom', title: 'Second', body: 'Frozen' },
        priority: 'medium',
        required: false,
        expectedLabels: ['a'],
        candidates: [{ key: 'a', title: 'Frozen topic', body: 'original text' }],
      })
      await restrictEvalSource(second, postId, 'public')
      const job = await runFor(id, { ...request, attempts: 3, byoKeyId: run.byoKeyId })
      const global_enabled = reason !== 'disabled'
      const restore = overrideDynamicConfigFieldsForTest(evalConfig, { global_enabled })
      onTestFinished(restore)
      if (reason !== 'disabled') await restrictEvalSource(caseId, postId, reason)
      const decisionFetch = vi.fn<StructuredDecisionFetch>()
      await processEvalJob(job, { decisionFetch })
      expect(decisionFetch).not.toHaveBeenCalled()
      restore()
      const expected = global_enabled ? [{ status: 'cancelled' }] : []
      expect((await listEvalRuns(await actorOf(id), evalSetId)).results).toMatchObject(expected)
    },
  )
  it.each(['private', 'restricted'])('rejects %s cases before enqueue', async visibility => {
    const { id, run, caseId, postId } = await personal()
    await restrictEvalSource(caseId, postId, visibility)
    await expect(runFor(id, run)).rejects.toMatchObject({ status: 403 })
  })
  it('validates and stores OpenRouter credentials with a metadata request', async () => {
    const { id, key } = await personal()
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    fixture.agent
      .get('https://openrouter.ai')
      .intercept({
        method: 'GET',
        path: '/api/v1/key',
        headers: { authorization: `Bearer ${key}` },
      })
      .reply(200, { data: {} })
    const saved = await fixture.run(() => storeCredential(id, 'openrouter', key))
    fixture.agent.assertNoPendingInterceptors()
    expect(saved).toEqual({
      id: expect.any(String),
      provider: 'openrouter',
      last_four: key.slice(-4),
    })
  })
  it('rejects Anthropic classifier keys before enqueue', async () => {
    const { id, run } = await personal('anthropic')
    await expect(runFor(id, run)).rejects.toThrow('Anthropic keys cannot run classifier evals')
  })
  it.each([
    ['openai', 'https://api.openai.com/v1/decisions', 'gpt-6-luna'],
    ['gemini', 'https://generativelanguage.googleapis.com/v1beta/decisions', GEMINI_DECISION_MODEL],
    ['openrouter', 'https://openrouter.ai/api/v1/decisions', 'openai/gpt-6-luna-decisions'],
  ] as const)(
    'bills all three %s attempts as personal Decisions usage',
    async (provider, url, model) => {
      const { id, key, request, run, history } = await personal(provider)
      const job = await runFor(id, { ...request, attempts: 3, byoKeyId: run.byoKeyId })
      const recordUsage = vi
        .fn<NonNullable<Dependencies['recordUsage']>>()
        .mockResolvedValue(undefined)
      const decisionFetch = vi.fn<StructuredDecisionFetch>(async () => {
        const probability = recordUsage.mock.calls.length === 1 ? 0.1 : 0.9
        return makeStructuredDecisionResponse(
          provider === 'openai'
            ? makeOpenAIStructuredDecisionBody({
                answers: [{ name: 'a', type: 'predicate', probability }],
              })
            : {
                model,
                answers: { a: { type: 'noul', noul: probability, confidence: 0.9 } },
                usage:
                  provider === 'gemini'
                    ? { total_input_tokens: 1000 }
                    : { input_tokens: 1000, output_tokens: 0, cost: 0.0001 },
              },
        )
      })
      const deps = { recordUsage, decisionFetch }
      await processEvalJob(job, deps)
      await makeEvalDue(job)
      await processEvalJob(job, deps)
      expect(decisionFetch).toHaveBeenCalledTimes(3)
      for (const [endpoint, init] of decisionFetch.mock.calls) {
        expect(endpoint).toBe(url)
        expect(init?.headers).toMatchObject(
          provider === 'gemini' ? { 'x-goog-api-key': key } : { authorization: `Bearer ${key}` },
        )
        expect(JSON.parse(typeof init?.body === 'string' ? init.body : '')).toMatchObject({ model })
      }
      expect(recordUsage.mock.calls.map(([bill]) => [bill.agentSlug, bill.transport])).toEqual(
        Array.from({ length: 3 }, () => [
          'eval-byo',
          provider === 'openrouter' ? 'openrouter' : 'direct',
        ]),
      )
      expect((await history()).attempts).toHaveLength(3)
    },
  )
  it('treats rejected Gemini credentials as a user error', async () => {
    const { id, run, history } = await personal()
    const job = await runFor(id, run)
    sentryCaptureExceptionMock.mockClear()
    await processEvalJob(job, {
      decisionFetch: async () => makeStructuredDecisionResponse({}, 403),
    })
    expect((await history()).run.status).toBe('failed')
    expect(sentryCaptureExceptionMock).not.toHaveBeenCalled()
  })
  it('keeps provider errors and credentials out of progress and history', async () => {
    const { id, run, key, history } = await personal()
    const job = await runFor(id, run)
    const progress = await personalProgress(job)
    expect(JSON.stringify(progress)).not.toContain(key)
    const checkCap = vi.fn<() => Promise<null>>(async () => null)
    sentryCaptureExceptionMock.mockClear()
    const generate = vi.fn<() => Promise<never>>(async () => {
      throw new Error(key)
    })
    await processEvalJob(job, { decisionFetch: generate, checkCap })
    expect(generate).toHaveBeenCalledTimes(1)
    expect(sentryCaptureExceptionMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Eval personal failed (provider-error)' }),
      expect.objectContaining({
        extra: expect.objectContaining({ stage: 'personal', jobId: job }),
      }),
    )
    expect(JSON.stringify(sentryCaptureExceptionMock.mock.calls)).not.toContain(key)
    expect(sentryCaptureExceptionMock.mock.calls.flat().map(String).join(' ')).not.toContain(key)
    expect(checkCap).not.toHaveBeenCalled()
    const results = await history()
    expect(JSON.stringify(results)).not.toContain(key)
    expect(results.run.arms).toMatchObject([{ provider: 'gemini', model: GEMINI_DECISION_MODEL }])
  })
})
