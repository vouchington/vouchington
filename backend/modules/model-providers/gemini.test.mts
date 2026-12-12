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
  it('requests schema-constrained JSON and bills thinking as output', async () => {
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue(json)
    const signal = new AbortController().signal
    const result = await generateJson(
      selection,
      { ...request, effort: 'low' },
      { deps: { geminiClient }, signal },
    )
    expect(geminiClient).toHaveBeenCalledExactlyOnceWith(
      selection.model,
      {
        systemInstruction: { parts: [{ text: request.instructions }] },
        contents: [{ role: 'user', parts: [{ text: request.input }] }],
        generationConfig: {
          maxOutputTokens: 1024,
          thinkingConfig: { thinkingLevel: 'LOW' },
          temperature: 0,
          responseMimeType: 'application/json',
          responseJsonSchema: request.schema,
        },
      },
      signal,
    )
    expect(result).toMatchObject({
      provider: 'gemini',
      model: json.modelVersion,
      responseId: json.responseId,
      usage: { inputTokens: 4, outputTokens: 902, reasoningOutputTokens: 646 },
      output: { simpleInteger: 42 },
    })
  })

  it('keeps billed usage on schema mismatch even if the caller parser accepts anything', async () => {
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue(json)
    await expect(
      generateJson(
        selection,
        { ...request, schema: { type: 'array' } },
        { deps: { geminiClient } },
      ),
    ).rejects.toMatchObject({
      code: 'invalid-response',
      billedResponse: { responseId: json.responseId, usage: { outputTokens: 902 } },
    })
  })

  it('never treats a successful answer without output usage as free', async () => {
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue({
      ...json,
      usageMetadata: { promptTokenCount: 4 },
    })
    await expect(
      generateJson(selection, request, { deps: { geminiClient } }),
    ).rejects.toMatchObject({
      code: 'invalid-response',
      ambiguousBilled: true,
    })
  })

  it('retains prompt and cache charges when a safety block has no candidates', async () => {
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue({
      responseId: 'blocked',
      usageMetadata: { promptTokenCount: 50, cachedContentTokenCount: 20 },
      promptFeedback: { blockReason: 'SAFETY' },
    })
    await expect(
      generateJson(selection, request, { deps: { geminiClient } }),
    ).rejects.toMatchObject({
      code: 'refusal',
      billedResponse: { usage: { inputTokens: 50, cacheReadTokens: 20, outputTokens: 0 } },
    })
  })

  const toolRequest: ToolTurnRequest = {
    instructions: 'Use tools.',
    messages: [{ role: 'user', text: 'Divide 100 by 2.' }],
    tools: [{ name: 'customDivide', description: 'Divide.', inputSchema: { type: 'object' } }],
    maxOutputTokens: 512,
  }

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

  it('links results to their function name and replays signed parts unchanged', async () => {
    const original = turn.candidates[0].content.parts[0]
    const signed = {
      functionCall: { ...original.functionCall, id: 'provider-id' },
      thoughtSignature: 'signature',
    }
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue({
      ...turn,
      candidates: [{ ...turn.candidates[0], content: { parts: [signed] } }],
    })
    const { output } = await generateToolTurn(selection, toolRequest, { deps: { geminiClient } })
    const [call] = output.toolCalls
    expect(call).toMatchObject({
      id: 'provider-id',
      name: 'customDivide',
      input: { denominator: 2, numerator: 100 },
    })
    await generateToolTurn(
      selection,
      {
        ...toolRequest,
        effort: 'high',
        messages: [
          ...toolRequest.messages,
          { role: 'assistant', ...output },
          { role: 'tool', results: [{ callId: call.id, content: '50' }] },
        ],
      },
      { deps: { geminiClient } },
    )
    expect(geminiClient.mock.calls[0][1]).not.toHaveProperty('generationConfig.thinkingConfig')
    expect(geminiClient.mock.calls[1][1]).toMatchObject({
      generationConfig: { thinkingConfig: { thinkingLevel: 'HIGH' } },
      contents: [
        { role: 'user' },
        { role: 'model', parts: [signed] },
        {
          role: 'user',
          parts: [
            {
              functionResponse: {
                id: 'provider-id',
                name: 'customDivide',
                response: { output: '50' },
              },
            },
          ],
        },
      ],
      tools: [
        {
          functionDeclarations: [
            { name: 'customDivide', parametersJsonSchema: { type: 'object' } },
          ],
        },
      ],
    })
  })

  it('creates a transcript-local id when Vertex omits the function id', async () => {
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue(turn)
    const result = await generateToolTurn(selection, toolRequest, { deps: { geminiClient } })
    expect(result.output.toolCalls[0].id).toBeTruthy()
    expect(result.output.providerItems).toEqual(turn.candidates[0].content.parts)
  })

  it('never acts on a truncated function call', async () => {
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue({
      ...turn,
      candidates: [{ ...turn.candidates[0], finishReason: 'MAX_TOKENS' }],
    })
    await expect(
      generateToolTurn(selection, toolRequest, { deps: { geminiClient } }),
    ).rejects.toMatchObject({
      code: 'output-truncated',
      billedResponse: { responseId: turn.responseId },
    })
  })
})

describe('Gemini billing on unusable responses', () => {
  it.each([
    { ...json, responseId: '' },
    { ...json, usageMetadata: { promptTokenCount: -1 } },
  ])('prevents retries on incomplete or invalid billing metadata %#', async response => {
    const geminiClient = vi.fn<GeminiClient>().mockResolvedValue(response)
    await expect(
      generateJson(selection, request, { deps: { geminiClient } }),
    ).rejects.toMatchObject({
      code: 'invalid-response',
      retryClass: 'permanent',
      ambiguousBilled: true,
    })
  })

  it.each([
    ['refusal', { finishReason: 'SAFETY' }],
    ['invalid-response', {}],
    ['invalid-response', { finishReason: 'STOP' }],
    ['invalid-response', { finishReason: 'STOP', content: { parts: [] } }],
    [
      'invalid-response',
      { finishReason: 'STOP', content: { parts: [{ functionCall: { name: 'bad', args: [] } }] } },
    ],
    ['invalid-response', turn.candidates[0]],
  ] as const)('retains usage for %s candidate %#', async (code, candidate) => {
    const geminiClient = vi
      .fn<GeminiClient>()
      .mockResolvedValue({ ...json, candidates: [candidate] })
    await expect(
      generateJson(selection, request, { deps: { geminiClient } }),
    ).rejects.toMatchObject({
      code,
      billedResponse: { responseId: json.responseId, usage: { inputTokens: 4, outputTokens: 902 } },
    })
  })
})
