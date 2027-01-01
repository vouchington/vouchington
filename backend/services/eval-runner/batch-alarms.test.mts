import { ageEvalJob } from '@voucha/test-helpers/data-stores/psql/eval-job-expiry'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { UnconfirmedVertexSubmission } from '@services/embeddings-batch/gemini-text'
import { APIError } from 'openai'
import Anthropic from '@anthropic-ai/sdk'
import { createStoryPostSuite } from '@voucha/test-helpers/entities/eval-story-post'
import { makeEvalDue } from '@voucha/test-helpers/data-stores/psql/eval-runner'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { processEvalJob, requestEvalRun } from './index.mts'

async function prepare(provider: 'anthropic' | 'openai' | 'gemini') {
  const { admin, evalSetId, promptVersionId } = await createStoryPostSuite(provider)
  const job = await requestEvalRun(admin, {
    evalSetId,
    promptVersionIds: [promptVersionId],
    attempts: 3,
  })
  // Exercise every occurrence independently of the shared hourly Sentry throttle.
  vi.stubEnv('NODE_ENV', 'development')
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
  vi.spyOn(console, 'error').mockReturnValue(undefined)
  return job
}

describe('platform batch alarms', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it.each(['anthropic', 'openai'] as const)('alarms at %s submission', async provider => {
    const job = await prepare(provider)
    await processEvalJob(job, {
      checkCap: async () => null,
      submit: async () => {
        if (provider === 'anthropic')
          throw new Anthropic.APIError(401, undefined, 'Unauthorized', new Headers())
        throw new APIError(401, {}, 'Unauthorized', new Headers())
      },
    })
    expect(console.warn).toHaveBeenCalledWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'provider-rejected',
      service: 'eval',
      provider,
      status: 401,
    })
  })

  it('alarms before upload when the platform OpenAI key is missing', async () => {
    const job = await prepare('openai')
    vi.stubEnv('OPENAI_API_KEY', '')
    await processEvalJob(job, { checkCap: async () => null })
    expect(console.warn).toHaveBeenCalledWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'client-unavailable',
      service: 'eval',
      provider: 'openai',
      status: undefined,
    })
  })

  it('alarms on a rejected Vertex receipt lookup after uncertain submission', async () => {
    const job = await prepare('gemini')
    await processEvalJob(job, {
      checkCap: async () => null,
      submit: async () => {
        throw new UnconfirmedVertexSubmission('unknown acceptance')
      },
    })
    await makeEvalDue(job)
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'GET', path: /\/batchPredictionJobs\?/ })
      .reply(403, {})
    vi.mocked(console.error).mockClear()
    await expect(fixture.run(() => processEvalJob(job))).rejects.toMatchObject({ status: 403 })
    expect(console.warn).toHaveBeenCalledWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'provider-rejected',
      service: 'eval',
      provider: 'gemini',
      status: 403,
    })
    expect(console.error).not.toHaveBeenCalled()
  })

  it.each(['active', 'refused'])(
    'alarms and rethrows a %s poll rejection without a second error log',
    async state => {
      const job = await prepare('openai')
      await processEvalJob(job, { checkCap: async () => null, submit: async () => 'batch' })
      const target = state === 'refused' ? await ageEvalJob(job) : job
      await makeEvalDue(target)
      const rejection = new APIError(403, {}, 'Forbidden', new Headers())
      await expect(
        processEvalJob(target, {
          poll: async () => {
            throw rejection
          },
        }),
      ).rejects.toBe(rejection)
      expect(console.warn).toHaveBeenCalledWith('Model provider alarm', {
        event: 'model_provider_alarm',
        kind: 'provider-rejected',
        service: 'eval',
        provider: 'openai',
        status: 403,
      })
      expect(console.error).not.toHaveBeenCalled()
    },
  )
})
