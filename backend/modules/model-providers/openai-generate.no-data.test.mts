import { describe, expect, it, vi } from 'vitest'
import type { OpenAIDeps } from './clients.mts'
import { generateJson } from './generate.mts'

const missingKeyRequest = {
  instructions: 'Return JSON.',
  input: 'input',
  schemaName: 'missing_key',
  schema: { type: 'object', properties: {}, required: [], additionalProperties: false },
  parse: (value: unknown) => value,
  maxOutputTokens: 1,
}

describe('default OpenAI JSON client', () => {
  it('converts a missing OpenAI client key before SDK construction', async () => {
    vi.stubEnv('OPENAI_API_KEY', '')
    try {
      await expect(
        generateJson({ provider: 'openai', model: 'gpt-6-luna' }, missingKeyRequest),
      ).rejects.toMatchObject({
        name: 'ModelProviderError',
        code: 'client-unavailable',
        retryClass: 'permanent',
        cause: { name: 'MissingModelClientCredentialError' },
      })
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('forwards caller abort signal through the platform OpenAI response creator', async () => {
    const controller = new AbortController()
    const createOpenAIResponse = vi.fn<NonNullable<OpenAIDeps['createOpenAIResponse']>>(
      async () =>
        ({
          id: 'resp-timeout-check',
          model: 'gpt-6-luna',
          output_text: '{}',
          usage: { input_tokens: 1, output_tokens: 1 },
        }) as unknown as Awaited<ReturnType<NonNullable<OpenAIDeps['createOpenAIResponse']>>>,
    )
    await generateJson({ provider: 'openai', model: 'gpt-6-luna' }, missingKeyRequest, {
      signal: controller.signal,
      deps: { createOpenAIResponse },
    })
    expect(createOpenAIResponse).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gpt-6-luna' }),
      expect.objectContaining({ signal: controller.signal }),
    )
  })
})
