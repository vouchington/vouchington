import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelProviderError } from '@vouchington/ai/providers'
import { reportFailure } from './report-failure.mts'

const job = {
  id: 'job-1',
  progress: {
    keyId: null,
    armIndex: 0,
    arms: [
      {
        provider: 'anthropic' as const,
        model: 'claude-haiku-5-5',
        prompt_version_id: 'version',
        provider_batch_ids: [],
        is_production_equivalent: false,
      },
    ],
  },
}

function failure(status: number, message: string) {
  const cause = Object.assign(new Error('private-sdk'), {
    request: { body: 'private-prompt', headers: { authorization: 'Bearer private-key' } },
    headers: { authorization: 'private-header' },
    error: { request_id: 'req_123', error: { type: 'invalid_request_error', message } },
  })
  return new ModelProviderError('invalid-request', 'private-wrapper', {
    status,
    retryClass: 'permanent',
    cause,
  })
}

describe('reportFailure', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('CI', '')
    vi.spyOn(console, 'error').mockReturnValue(undefined)
    vi.spyOn(console, 'warn').mockReturnValue(undefined)
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it.each([400, 401, 403, 404])('projects one bounded, single-line rejection for %i', status => {
    const detail = reportFailure(
      job,
      'agent',
      failure(status, `Bad\n  parameter ${'x'.repeat(400)}`),
    )
    expect(console.error).toHaveBeenCalledOnce()
    const line = String(vi.mocked(console.error).mock.calls[0]![0])
    expect(line).not.toMatch(/private-|[\r\n]/)
    expect(JSON.parse(line.slice(line.indexOf('{')))).toMatchObject({
      jobId: 'job-1',
      stage: 'agent',
      status,
      code: 'invalid-request',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      providerErrorType: 'invalid_request_error',
      providerRequestId: 'req_123',
      providerMessage: `Bad parameter ${'x'.repeat(286)}`,
    })
    expect(detail).not.toHaveProperty('providerMessage')
  })

  it.each([
    'messages: at least one message is required',
    'messages.0.content.1.text: Input should be a valid string',
    'system: Input should be a valid string',
    'tools.0.input_schema: Invalid schema',
    "Use 'medium' with `claude-haiku-5-5`",
    'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header',
  ])('keeps a provider explanation: %s', message => {
    reportFailure(job, 'agent', failure(400, message))
    const line = String(vi.mocked(console.error).mock.calls[0]![0])
    const fields = JSON.parse(line.slice(line.indexOf('{')))
    expect(fields).toHaveProperty('providerMessage', message)
    expect(fields).not.toHaveProperty('providerMessageWithheld')
  })

  it.each([
    'messages.0.content: invalid value for "content": "private-prompt"',
    'system: "private-prompt"',
    "Invalid value 'private-prompt",
    'Invalid value `private-prompt"',
    '"input": "private-prompt"',
    'tools.0.input_schema: Bearer private-key',
  ])('marks a withheld explanation without printing the echo: %s', message => {
    reportFailure(job, 'agent', failure(400, message))
    const line = String(vi.mocked(console.error).mock.calls[0]![0])
    const fields = JSON.parse(line.slice(line.indexOf('{')))
    expect(fields).toHaveProperty('providerMessageWithheld', true)
    expect(fields).not.toHaveProperty('providerMessage')
    expect(line).not.toContain('private-')
  })

  it.each(["'", '"', '`'])('redacts values delimited by %s before truncating', quote => {
    const echoed = `${quote}Jane Doe, 123 Main Street${quote}`
    reportFailure(
      job,
      'agent',
      failure(
        400,
        `messages.0.content.0.text: Invalid value ${echoed} for ${quote}max_tokens${quote}`,
      ),
    )
    const line = String(vi.mocked(console.error).mock.calls[0]![0])
    expect(JSON.parse(line.slice(line.indexOf('{')))).toHaveProperty(
      'providerMessage',
      `messages.0.content.0.text: Invalid value [redacted] for ${quote}max_tokens${quote}`,
    )
    expect(line).not.toContain('Jane')
  })

  it('redacts lowercase names and account handles even when they look like identifiers', () => {
    reportFailure(job, 'agent', failure(400, "Invalid 'jane' or `jane_doe` for 'max_tokens'"))
    const line = String(vi.mocked(console.error).mock.calls[0]![0])
    expect(JSON.parse(line.slice(line.indexOf('{')))).toHaveProperty(
      'providerMessage',
      "Invalid [redacted] or [redacted] for 'max_tokens'",
    )
    expect(line).not.toContain('jane')
  })

  it('omits personal, transient and credential-bearing explanations and ignores personal alarms', () => {
    const personal = { ...job, progress: { ...job.progress, keyId: 'key-id' } }
    reportFailure(personal, 'personal', failure(400, 'private-personal'))
    reportFailure(job, 'agent', failure(429, 'private-transient'))
    reportFailure(job, 'agent', failure(400, 'Incorrect API key provided: sk-private-key'))
    reportFailure(
      personal,
      'personal',
      new ModelProviderError('authentication', 'private', { status: 401, retryClass: 'permanent' }),
    )
    expect(console.error).toHaveBeenCalledTimes(3)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /private|providerMessage"/,
    )
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('drops echoed inputs and never uses an SDK message as the parsed body', () => {
    reportFailure(job, 'agent', failure(400, 'Invalid input: {"content":"private-prompt"}'))
    reportFailure(
      job,
      'agent',
      new ModelProviderError('invalid-request', 'private-wrapper', {
        retryClass: 'permanent',
        status: 400,
        cause: Object.assign(new Error('private-sdk'), { error: new Error('private-nested') }),
      }),
    )
    expect(console.error).toHaveBeenCalledTimes(2)
    expect(vi.mocked(console.error).mock.calls[1]![0]).not.toContain('providerMessageWithheld')
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(
      /private|providerMessage"/,
    )
  })

  it('attributes operator alarms to the actual judge provider', () => {
    // Production logs an alarm once an hour, and an earlier file in this process may have used it.
    vi.stubEnv('NODE_ENV', 'development')
    reportFailure(
      job,
      'judge',
      new ModelProviderError('permission', 'private', { status: 403, retryClass: 'permanent' }),
      { provider: 'openai', model: 'judge-model' },
    )
    expect(console.warn).toHaveBeenCalledExactlyOnceWith('[model-providers] provider alarm', {
      kind: 'provider-rejected',
      provider: 'openai',
      service: 'eval-judge',
      status: 403,
    })
  })
})
