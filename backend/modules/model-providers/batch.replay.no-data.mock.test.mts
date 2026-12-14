import { validatePersonalCredential } from './validate-key.mts'
import { wire } from '../../test-helpers/batch-wire.mts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJsonProvider } from './json-provider.mts'

const replay = await vi.hoisted(async () => {
  const { createProviderReplay } = await import('@vouchington/server-utils/provider-replay')
  const transport = createProviderReplay({ chunkBytes: 11 })
  const { getLongRunningExternalFetch } = await import('@modules/utils')
  // Let the SDK check FormData against the actual Undici transport. Only the data URL is local.
  const fetch = new Proxy(transport.fetch, {
    apply(target, _receiver, [url, init]: Parameters<typeof transport.fetch>) {
      return url === 'data:,' ? getLongRunningExternalFetch()(url, init) : target(url, init)
    },
  })
  return { ...transport, fetch }
})

vi.mock(import('@anthropic-ai/sdk'), async importOriginal => {
  const actual = await importOriginal()
  const { replayClient } = await import('@vouchington/server-utils/provider-replay')
  return { ...actual, default: replayClient(actual.default, replay) }
})

vi.mock(import('openai'), async importOriginal => {
  const actual = await importOriginal()
  const { replayClient } = await import('@vouchington/server-utils/provider-replay')
  return { ...actual, default: replayClient(actual.default, replay) }
})

const anthropic = { provider: 'anthropic', model: 'claude-haiku-5-5' } as const
const openai = { provider: 'openai', model: 'gpt-6-luna' } as const
const request = {
  input: 'Frozen text',
  instructions: 'Classify.',
  schemaName: 'answer',
  schema: {
    type: 'object',
    required: ['ok'],
    properties: { ok: { type: 'boolean' } },
    additionalProperties: false,
  },
  parse: (value: unknown) => value,
  maxOutputTokens: 100,
}
const items = ['one', 'two', 'three'].map(id => ({ id, request }))
const usage = { input_tokens: 100, output_tokens: 20 }

function answer(text: string) {
  return {
    object: 'response',
    id: 'resp_ok',
    model: openai.model,
    status: 'completed',
    usage,
    output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
  }
}

describe('JSON batches', () => {
  beforeEach(() => {
    replay.reset()
    vi.stubEnv('ANTHROPIC_API_KEY', 'platform')
    vi.stubEnv('OPENAI_API_KEY', 'platform')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each([anthropic, openai])('validates $provider with one metadata request', async selection => {
    replay.respondWith(wire({ id: selection.model }))
    expect(await validatePersonalCredential(selection, 'personal')).toBe(true)
    expect(replay.requests).toHaveLength(1)
    expect(replay.requests[0]?.method).toBe('GET')
  })

  it('submits structured Messages on the selected key and leaves a running batch pending', async () => {
    replay.respondWith(wire({ id: 'msgbatch' }), wire({ processing_status: 'in_progress' }))
    const provider = createJsonProvider(anthropic, 'personal')
    const receipt = await provider.submit(items)
    expect(replay.requests[0]?.json()).toMatchObject({
      requests: items.map(({ id }) => ({
        custom_id: id,
        params: {
          model: anthropic.model,
          system: request.instructions,
          output_config: { format: { schema: request.schema } },
        },
      })),
    })
    expect(await provider.poll(receipt, items)).toBeNull()
    expect(replay.requests.map(r => r.headers.authorization)).toEqual([
      'Bearer personal',
      'Bearer personal',
    ])
    replay.assertDrained()
  })

  it('preserves billed invalid Messages and matches unordered successes and expirations by id', async () => {
    const batch = wire({
      id: 'msgbatch',
      processing_status: 'ended',
      results_url: 'https://api.anthropic.com/v1/messages/batches/msgbatch/results',
    })
    const message = { model: anthropic.model, stop_reason: 'end_turn', usage }
    replay.respondWith(
      batch,
      batch,
      wire([
        { custom_id: 'three', result: { type: 'expired' } },
        {
          custom_id: 'two',
          result: {
            type: 'succeeded',
            message: { ...message, id: 'm2', content: [{ type: 'text', text: '{}' }] },
          },
        },
        {
          custom_id: 'one',
          result: {
            type: 'succeeded',
            message: { ...message, id: 'm1', content: [{ type: 'text', text: '{"ok":true}' }] },
          },
        },
      ]),
    )
    const results = await createJsonProvider(anthropic).poll('msgbatch', items)
    expect(results?.get('one')).toMatchObject({
      result: { output: { ok: true }, responseId: 'm1', serviceTier: 'batch' },
    })
    expect(results?.get('two')).toMatchObject({
      error: 'invalid_output',
      billed: { responseId: 'm2', serviceTier: 'batch', usage: { inputTokens: 100 } },
    })
    expect(results?.get('three')).toEqual({ error: 'timeout' })
    replay.assertDrained()
  })

  it('uploads Responses JSONL before starting a batch with the returned file id', async () => {
    replay.respondWith(wire({ id: 'input' }), wire({ id: 'openai_batch' }))
    expect(await createJsonProvider(openai, 'personal').submit(items)).toBe('openai_batch')
    expect(replay.requests[0]?.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
    const upload = replay.requests[0]?.body?.toString()
    expect(upload).toContain('filename="requests.jsonl"')
    expect(upload).toContain('"custom_id":"one","method":"POST","url":"/v1/responses"')
    expect(upload).toContain('"input":"Frozen text"')
    expect(upload).toContain('"model":"gpt-6-luna"')
    expect(replay.requests[1]?.json()).toMatchObject({
      input_file_id: 'input',
      endpoint: '/v1/responses',
      completion_window: '24h',
    })
    expect(replay.requests.map(r => r.headers.authorization)).toEqual([
      'Bearer personal',
      'Bearer personal',
    ])
    replay.assertDrained()
  })

  it('reads partial Responses output and error files and accounts for omitted items', async () => {
    replay.respondWith(
      wire({ status: 'cancelled', output_file_id: 'output', error_file_id: 'errors' }),
      wire([{ custom_id: 'two', response: { status_code: 200, body: answer('{"ok":false}') } }]),
      wire([{ custom_id: 'one', error: { code: 'batch_expired' } }]),
    )
    const results = await createJsonProvider(openai).poll('openai_batch', items)
    expect(results?.get('one')).toEqual({
      error: 'timeout',
      diagnostic: { batchId: 'openai_batch', customId: 'one', errors: [{ code: 'batch_expired' }] },
    })
    expect(results?.get('two')).toMatchObject({
      result: { output: { ok: false }, serviceTier: 'batch', usage: { outputTokens: 20 } },
    })
    expect(results?.get('three')).toEqual({ error: 'cancelled' })
    replay.assertDrained()
  })

  it('uses the personal Anthropic key for a synchronous pilot and rejects a blank key', async () => {
    await expect(createJsonProvider(anthropic, '  ').generate(request)).rejects.toMatchObject({
      code: 'client-unavailable',
      retryClass: 'permanent',
      ambiguousBilled: false,
    })
    expect(replay.requests).toHaveLength(0)
    replay.respondWith(
      wire({
        id: 'pilot-message',
        model: anthropic.model,
        stop_reason: 'end_turn',
        usage,
        content: [{ type: 'text', text: '{"ok":true}' }],
      }),
    )
    const result = await createJsonProvider(anthropic, 'personal').generate(request)
    expect(result.output).toEqual({ ok: true })
    expect(replay.requests[0]?.headers.authorization).toBe('Bearer personal')
    replay.assertDrained()
  })

  it('keeps complete results on either side of a malformed JSONL row', async () => {
    const row = (id: string) =>
      JSON.stringify({ custom_id: id, response: { status_code: 200, body: answer('{"ok":true}') } })
    replay.respondWith(wire({ status: 'completed', output_file_id: 'output' }), {
      ...wire([]),
      body: Buffer.from([row('one'), '{broken', row('three')].join('\n')),
    })
    const results = await createJsonProvider(openai).poll('partial', items)
    expect(results?.get('one')).toMatchObject({ result: { output: { ok: true } } })
    expect(results?.get('two')).toEqual({
      error: 'provider',
      diagnostic: { batchId: 'partial', customId: 'two', errors: [{ type: 'malformed_result' }] },
    })
    expect(results?.get('three')).toMatchObject({ result: { output: { ok: true } } })
    replay.assertDrained()
  })

  it('keeps only structured causes for a rejected OpenAI batch and non-200 row', async () => {
    const error = { type: 'invalid_request_error', code: 'bad_param', message: 'Frozen text' }
    replay.respondWith(
      wire({
        status: 'failed',
        errors: { data: [{ code: 'invalid_json', line: 2, message: 'Frozen text' }] },
        error_file_id: 'errors',
      }),
      wire([{ custom_id: 'one', response: { status_code: 400, body: { error } } }]),
    )
    const results = await createJsonProvider(openai).poll('bad_batch', items)
    expect(results?.get('one')).toEqual({
      error: 'provider',
      diagnostic: {
        batchId: 'bad_batch',
        customId: 'one',
        errors: [{ type: 'invalid_request_error', code: 'bad_param', status: 400 }],
      },
    })
    expect(results?.get('two')).toEqual({
      error: 'provider',
      diagnostic: {
        batchId: 'bad_batch',
        customId: 'two',
        errors: [{ code: 'invalid_json', line: 2 }],
      },
    })
    replay.assertDrained()
  })

  it('retains the Anthropic error category and detail code without the message', async () => {
    const batch = wire({
      id: 'rejected',
      processing_status: 'ended',
      results_url: 'https://api.anthropic.com/v1/messages/batches/rejected/results',
    })
    const error = {
      type: 'billing_error',
      message: 'Frozen text',
      details: { error_code: 'enforced_spend_limit_reached' },
    }
    replay.respondWith(
      batch,
      batch,
      wire([{ custom_id: 'one', result: { type: 'errored', error: { type: 'error', error } } }]),
    )
    const results = await createJsonProvider(anthropic).poll('rejected', items)
    expect(results?.get('one')).toEqual({
      error: 'provider',
      diagnostic: {
        batchId: 'rejected',
        customId: 'one',
        errors: [{ type: 'billing_error', code: 'enforced_spend_limit_reached' }],
      },
    })
    replay.assertDrained()
  })

  it('uses the supplied OpenAI key on a synchronous pilot without retaining its response', async () => {
    replay.respondWith(wire(answer('{"ok":true}')))
    const result = await createJsonProvider(openai, 'pilot').generate(request)
    expect(result.output).toEqual({ ok: true })
    expect(replay.requests[0]?.headers.authorization).toBe('Bearer pilot')
    expect(replay.requests[0]?.json()).toMatchObject({ store: false })
  })

  it.each([anthropic, openai])(
    'rejects duplicate ids before submitting to $provider',
    async selection => {
      await expect(
        createJsonProvider(selection).submit([...items, items[0]!]),
      ).rejects.toMatchObject({
        code: 'invalid-request',
        retryClass: 'permanent',
        ambiguousBilled: false,
      })
      expect(replay.requests).toHaveLength(0)
    },
  )
})
