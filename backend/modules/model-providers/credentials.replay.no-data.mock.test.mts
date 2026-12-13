import { generateJson } from './generate.mts'
import { wire } from '../../test-helpers/batch-wire.mts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJsonProvider } from './json-provider.mts'

const replay = await vi.hoisted(async () => {
  const { createProviderReplay } = await import('vouchington-tooling/provider-replay')
  return createProviderReplay()
})
vi.mock(import('openai'), async importOriginal => {
  const actual = await importOriginal()
  const { replayClient } = await import('vouchington-tooling/provider-replay')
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
})
