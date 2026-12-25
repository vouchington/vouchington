import { describe, expect, it, vi } from 'vitest'
import type { GenerateJsonRequest, ToolTurnRequest } from '@vouchington/ai/providers'
import { generateJson } from './generate.mts'
import { generateToolTurn } from './tool-turn.mts'
import type { GeminiClient } from './google-client.mts'
// First response bodies from googleapis/js-genai at a11cf4e586fc,
// test/system/recordings/Client_Tests_generateContent_Vertex_AI_should_generate_content_with_given_valid_json_schema_in_responseJsonSchema.json
// and Chats_Tests_chats_function_calling_Vertex_AI_with_function_calling.json (Apache-2.0).
import json from './fixtures/gemini-json.json' with { type: 'json' }
import turn from './fixtures/gemini-function.json' with { type: 'json' }

const selection = { provider: 'gemini', model: 'gemini-3.5-flash' } as const
const request: GenerateJsonRequest<unknown> = {
  instructions: 'Return sample data.',
  input: 'Give an example.',
  maxOutputTokens: 1024,
  schemaName: 'example',
  schema: {
    type: 'object',
    required: ['simpleInteger'],
    properties: { simpleInteger: { type: 'integer' } },
  },
  parse: value => value,
  temperature: 0,
}

describe('Gemini generateContent', () => {
  const toolRequest: ToolTurnRequest = {
    instructions: 'Use tools.',
    messages: [{ role: 'user', text: 'Divide 100 by 2.' }],
    tools: [{ name: 'customDivide', description: 'Divide.', inputSchema: { type: 'object' } }],
    maxOutputTokens: 512,
  }

  it('passes on the caller signal and selects the platform price tier for both calls', async () => {
    const geminiClient = vi
      .fn<GeminiClient>()
      .mockResolvedValueOnce(json)
      .mockResolvedValueOnce(turn)
    const { signal } = new AbortController()
    const options = { deps: { geminiClient }, signal }
    await expect(generateJson(selection, request, options)).resolves.toMatchObject({
      serviceTier: 'standard',
      output: { simpleInteger: 42 },
    })
    await expect(generateToolTurn(selection, toolRequest, options)).resolves.toMatchObject({
      serviceTier: 'standard',
      output: { toolCalls: [{ name: 'customDivide' }] },
    })
    expect(geminiClient.mock.calls.map(call => call[2]?.signal)).toEqual([signal, signal])
  })

  it('does not fall back to a platform provider when given a mismatched Gemini key', async () => {
    await expect(
      generateJson({ provider: 'openai', model: 'gpt-6-luna' }, request, {
        geminiApiKey: 'synthetic-key',
      }),
    ).rejects.toMatchObject({ code: 'invalid-request' })
  })

  it('keeps Pro off Vertex and selects the user-key price tier for both calls', async () => {
    const pro = { ...selection, model: 'gemini-3.1-pro-preview' }
    const geminiClient = vi.fn<GeminiClient>()
    const deps = { geminiClient }
    await expect(generateJson(pro, request, { deps })).rejects.toMatchObject({
      code: 'unsupported-parameter',
    })
    await expect(generateToolTurn(pro, toolRequest, { deps })).rejects.toMatchObject({
      code: 'unsupported-parameter',
    })
    expect(geminiClient).not.toHaveBeenCalled()
    geminiClient
      .mockResolvedValueOnce({ ...json, modelVersion: pro.model })
      .mockResolvedValueOnce({ ...turn, modelVersion: pro.model })
    const options = { deps, geminiApiKey: 'synthetic-key' }
    await expect(generateJson(pro, request, options)).resolves.toMatchObject({
      model: pro.model,
      serviceTier: 'gemini-api',
    })
    await expect(generateToolTurn(pro, toolRequest, options)).resolves.toMatchObject({
      model: pro.model,
      serviceTier: 'gemini-api',
    })
  })
})
