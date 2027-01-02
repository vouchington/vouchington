import Anthropic from '@anthropic-ai/sdk'
import { APIError, OpenAIError } from 'openai'
import assert from 'http-assert'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StructuredDecisionError } from '@vouchington/ai/structured-decisions'
import { createStructuredDecisionClient } from '@modules/structured-decisions'
import { ModelProviderError } from '@vouchington/ai/providers'
import { GoogleBatchApiError, googleRequest } from '@services/embeddings-batch/google-http'
import type { Run } from '@services/evals/run-types'
import { reportFailure } from './report-failure.mts'

function job(provider: Run['arms'][number]['provider'], keyId: string | null = null) {
  return {
    id: 'eval-job',
    progress: {
      keyId,
      armIndex: 0,
      arms: [
        {
          provider,
          model: 'test-model',
          prompt_version_id: 'prompt',
          provider_batch_ids: [],
          is_production_equivalent: true,
        },
      ],
    },
  }
}

describe('platform eval alarms', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.spyOn(console, 'warn').mockReturnValue(undefined)
    vi.spyOn(console, 'error').mockReturnValue(undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })
  it.each(['agent', 'pilot', 'judge', 'submit'])(
    'alarms for raw OpenAI authentication at %s',
    stage => {
      reportFailure(job('openai'), stage, new APIError(401, {}, 'rejected', new Headers()))
      expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
        event: 'model_provider_alarm',
        kind: 'provider-rejected',
        provider: 'openai',
        service: stage === 'judge' ? 'eval-judge' : 'eval',
        status: 401,
      })
    },
  )
  it.each([
    [401, 'Unauthorized', 'provider-rejected'],
    [400, 'Your credit balance is too low to access the Anthropic API.', 'credit-balance-too-low'],
  ] as const)('classifies Anthropic submit HTTP %i', (status, message, kind) => {
    reportFailure(
      job('anthropic'),
      'submit',
      new Anthropic.APIError(status, undefined, message, new Headers()),
    )
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind,
      provider: 'anthropic',
      service: 'eval',
      status,
    })
  })
  it('identifies missing OpenAI SDK credentials without matching arbitrary errors', () => {
    reportFailure(job('openai'), 'submit', new Error('Missing credentials.'))
    expect(console.warn).not.toHaveBeenCalled()
    reportFailure(
      job('openai'),
      'submit',
      new OpenAIError('Missing credentials. Please pass an apiKey.'),
    )
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'client-unavailable',
      provider: 'openai',
      service: 'eval',
      status: undefined,
    })
  })
  it('ignores a local authorization refusal', () => {
    let status
    try {
      assert(false, 403, 'Eval access denied')
    } catch (err) {
      status = reportFailure(job('openai'), 'agent', err).status
    }
    expect(status).toBe(403)
    expect(console.warn).not.toHaveBeenCalled()
  })
  it.each([401, 403])('alarms for a cause-free Decisions %i', status => {
    reportFailure(
      job('openai'),
      'decisions',
      new StructuredDecisionError('provider-error', 'rejected', status),
    )
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'provider-rejected',
      service: 'eval',
      provider: 'openai',
      status,
    })
  })
  it('distinguishes missing credentials from other invalid Decisions inputs', () => {
    reportFailure(
      job('gemini'),
      'decisions',
      new StructuredDecisionError('invalid-request', 'malformed'),
    )
    expect(console.warn).not.toHaveBeenCalled()
    try {
      createStructuredDecisionClient({ transport: 'gemini', apiKey: ' ' })
    } catch (err) {
      reportFailure(job('gemini'), 'decisions', err)
    }
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'client-unavailable',
      service: 'eval',
      provider: 'gemini',
      status: undefined,
    })
  })
  it('excludes personal and typesafe arms as well as transient failures', () => {
    const rejected = new StructuredDecisionError('provider-error', 'rejected', 401)
    reportFailure(job('typesafe'), 'decisions', rejected)
    reportFailure(job('gemini', 'personal-key'), 'decisions', rejected)
    reportFailure(
      job('openai'),
      'decisions',
      new StructuredDecisionError('provider-error', 'retry', 503),
    )
    reportFailure(job('gemini'), 'submit', new GoogleBatchApiError(429, false))
    expect(console.warn).not.toHaveBeenCalled()
  })
  it.each([
    [401, true],
    [403, false],
  ] as const)('alarms for Gemini batch HTTP %i (storage=%s)', (status, storage) => {
    reportFailure(job('gemini'), 'submit', new GoogleBatchApiError(status, storage))
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'provider-rejected',
      provider: 'gemini',
      service: 'eval',
      status,
    })
  })
  it('recognizes a token failure wrapped during Vertex job creation', () => {
    const cause = new ModelProviderError('client-unavailable', 'token unavailable', {
      retryClass: 'transient',
    })
    reportFailure(job('gemini'), 'submit', new Error('unknown acceptance', { cause }))
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'client-unavailable',
      provider: 'gemini',
      service: 'eval',
      status: undefined,
    })
  })
  it('preserves cancellation before credential acquisition', async () => {
    const reason = new Error('aborted')
    await expect(googleRequest('', { signal: AbortSignal.abort(reason) })).rejects.toBe(reason)
  })
  it('reports a missing Vertex token configuration before batch dispatch', async () => {
    vi.stubEnv('VERTEX_LOCATION', '')
    // Another test file in this process may have cached a token. Expire it, whatever its date.
    vi.spyOn(Date, 'now').mockReturnValueOnce(Number.POSITIVE_INFINITY)
    try {
      await googleRequest('')
    } catch (err) {
      reportFailure(job('gemini'), 'submit', err)
    }
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('Model provider alarm', {
      event: 'model_provider_alarm',
      kind: 'client-unavailable',
      provider: 'gemini',
      service: 'eval',
      status: undefined,
    })
  })
})
