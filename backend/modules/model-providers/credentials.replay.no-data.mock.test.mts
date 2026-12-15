import { generateToolTurn } from './tool-turn.mts'
import { wire } from '../../test-helpers/batch-wire.mts'
import type { ToolTurnRequest } from '@vouchington/ai/providers'
import { generateJson } from './generate.mts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJsonProvider } from './json-provider.mts'

const replay = await vi.hoisted(async () => {
  const { createProviderReplay } = await import('@vouchington/server-utils/provider-replay')
  return createProviderReplay()
})
vi.mock(import('openai'), async importOriginal => {
  const actual = await importOriginal()
  const { replayClient } = await import('@vouchington/server-utils/provider-replay')
  return { ...actual, default: replayClient(actual.default, replay) }
})

vi.mock(import('@anthropic-ai/sdk'), async importOriginal => {
  const actual = await importOriginal()
  const { replayClient } = await import('@vouchington/server-utils/provider-replay')
  return { ...actual, default: replayClient(actual.default, replay) }
})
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
const items = [{ id: 'one', request }]
describe('credential routing', () => {
  beforeEach(() => {
    replay.reset()
    vi.stubEnv('OPENAI_API_KEY', 'platform')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })
  it('never falls back to platform credentials', async () => {
    const provider = createJsonProvider(openai, '  ')
    const missing = { code: 'client-unavailable', retryClass: 'permanent', ambiguousBilled: false }
    await expect(provider.generate(request)).rejects.toMatchObject(missing)
    await expect(provider.submit(items)).rejects.toMatchObject(missing)
    await expect(provider.poll('batch', items)).rejects.toMatchObject(missing)
    await expect(
      generateJson({ provider: 'gemini', model: 'gemini-3.5-flash' }, request, {
        apiKey: 'synthetic',
      }),
    ).rejects.toMatchObject({ code: 'invalid-request', retryClass: 'permanent' })
    expect(replay.requests).toHaveLength(0)
  })

  it('rejects Gemini submit and poll before sending credentials or inputs', async () => {
    const provider = createJsonProvider(
      { provider: 'gemini', model: 'gemini-3.5-flash' },
      'synthetic-key',
    )
    const unsupported = {
      code: 'unsupported-parameter',
      retryClass: 'permanent',
      ambiguousBilled: false,
    }
    await expect(provider.submit(items)).rejects.toMatchObject(unsupported)
    await expect(provider.poll('batch', items)).rejects.toMatchObject(unsupported)
    expect(replay.requests).toHaveLength(0)
  })

  it('routes tool turns through the selected personal provider without storing OpenAI output', async () => {
    const turn: ToolTurnRequest = {
      instructions: 'Submit.',
      messages: [{ role: 'user', text: 'Topics' }],
      tools: [{ name: 'submit_topics', description: 'Submit.', inputSchema: { type: 'object' } }],
      maxOutputTokens: 1000,
    }
    const options = { apiKey: 'personal' }
    await expect(
      generateToolTurn({ provider: 'gemini', model: 'gemini-3.5-flash' }, turn, options),
    ).rejects.toThrow('Use Gemini credentials')
    const anthropic = { provider: 'anthropic', model: 'claude-haiku-5-5' } as const
    const usage = { input_tokens: 10, output_tokens: 5 }
    replay.respondWith(
      wire({
        id: 'msg_1',
        model: anthropic.model,
        stop_reason: 'tool_use',
        usage,
        content: [
          { type: 'tool_use', id: 'tool_1', name: 'submit_topics', input: { topic_ids: [] } },
        ],
      }),
      wire({
        object: 'response',
        id: 'resp_1',
        model: openai.model,
        status: 'completed',
        usage,
        output: [
          {
            type: 'function_call',
            name: 'submit_topics',
            call_id: 'call_1',
            arguments: '{"topic_ids":[]}',
          },
        ],
      }),
    )
    await generateToolTurn(anthropic, turn, options)
    await generateToolTurn(openai, turn, options)
    expect(replay.requests.map(r => r.headers.authorization)).toEqual([
      'Bearer personal',
      'Bearer personal',
    ])
    expect(replay.requests[1]?.json()).toMatchObject({ store: false })
    replay.assertDrained()
  })
})
