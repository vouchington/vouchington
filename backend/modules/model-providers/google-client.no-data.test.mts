import { validatePersonalCredential } from './validate-key.mts'
import { describe, expect, it, vi } from 'vitest'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { createJsonProvider } from './json-provider.mts'
import { generateJson } from './generate.mts'
import { createGeminiApiClient, vertexGeminiClient } from './google-client.mts'

const model = 'gemini-3.5-flash'
const body = { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] }
const apiOrigin = 'https://generativelanguage.googleapis.com'
const apiPath = '/v1beta/models/gemini-3.5-flash:generateContent'

describe('Gemini HTTP transport', () => {
  it('checks personal access with a model lookup and no query credential', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get(apiOrigin)
      .intercept({
        method: 'GET',
        path: '/v1beta/models/gemini-3.5-flash',
        headers: { 'x-goog-api-key': 'personal' },
      })
      .reply(200, { name: model })
    expect(
      await fixture.run(() =>
        validatePersonalCredential({ provider: 'gemini', model }, 'personal'),
      ),
    ).toBe(true)
  })

  function failedLookup(status: number) {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get(apiOrigin)
      .intercept({ method: 'GET', path: '/v1beta/models/gemini-3.5-flash' })
      .reply(status, 'personal')
    return fixture.run(() => validatePersonalCredential({ provider: 'gemini', model }, 'personal'))
  }
  it('rejects unauthorized credentials', async () => {
    await expect(failedLookup(403)).resolves.toBe(false)
  })
  it('sanitizes metadata outages', async () => {
    await expect(failedLookup(503)).rejects.toThrow('Provider validation unavailable')
  })

  it('sends platform calls to Vertex US with the federated bearer token', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({
        method: 'POST',
        path: '/v1/projects/synthetic-project/locations/us/publishers/google/models/gemini-3.5-flash:generateContent',
        body: JSON.stringify(body),
        headers: { authorization: 'Bearer synthetic-vertex-token' },
      })
      .reply(200, { responseId: 'vertex' })

    await expect(fixture.run(() => vertexGeminiClient(model, body))).resolves.toEqual({
      responseId: 'vertex',
    })
    fixture.agent.assertNoPendingInterceptors()
  })

  it('requires no platform credentials and sends a user key only in the Gemini API header', async () => {
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    vi.stubEnv('VERTEX_PROJECT_ID', '')
    fixture.agent
      .get(apiOrigin)
      .intercept({
        method: 'POST',
        path: apiPath,
        headers: { 'x-goog-api-key': 'synthetic-key' },
        body: JSON.stringify(body),
      })
      .reply(200, { responseId: 'byo' })
    const client = createGeminiApiClient('synthetic-key')
    await expect(fixture.run(() => client(model, body))).resolves.toEqual({ responseId: 'byo' })
    fixture.agent.assertNoPendingInterceptors()
  })

  it('sends a keyed Pro request to the Gemini API and records its tier', async () => {
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    const pro = 'gemini-3.1-pro-preview'
    fixture.agent
      .get(apiOrigin)
      .intercept({
        method: 'POST',
        path: `/v1beta/models/${pro}:generateContent`,
        headers: { 'x-goog-api-key': 'synthetic-key' },
      })
      .reply(200, {
        responseId: 'pro',
        modelVersion: pro,
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 },
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '1' }] } }],
      })
    const result = await fixture.run(() =>
      generateJson(
        { provider: 'gemini', model: pro },
        {
          input: 'One',
          instructions: 'Return an integer.',
          schema: { type: 'integer' },
          schemaName: 'number',
          parse: value => value,
          maxOutputTokens: 32,
        },
        { geminiApiKey: 'synthetic-key' },
      ),
    )
    expect(result).toMatchObject({ output: 1, model: pro, serviceTier: 'gemini-api' })
    fixture.agent.assertNoPendingInterceptors()
  })

  it('uses the bound Gemini key for a model also available on Vertex', async () => {
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    fixture.agent
      .get(apiOrigin)
      .intercept({
        method: 'POST',
        path: apiPath,
        headers: { 'x-goog-api-key': 'synthetic-key' },
      })
      .reply(200, {
        responseId: 'flash',
        modelVersion: model,
        usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 },
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '1' }] } }],
      })
    const provider = createJsonProvider({ provider: 'gemini', model }, 'synthetic-key')
    const result = await fixture.run(() =>
      provider.generate({
        input: 'One',
        instructions: 'Return an integer.',
        schema: { type: 'integer' },
        schemaName: 'number',
        parse: value => value,
        maxOutputTokens: 32,
      }),
    )
    expect(result).toMatchObject({
      output: 1,
      model,
      serviceTier: 'gemini-api',
      responseId: 'flash',
    })
    fixture.agent.assertNoPendingInterceptors()
  })

  it('keeps Pro off the platform even for a direct client call', async () => {
    await expect(vertexGeminiClient('gemini-3.1-pro-preview', body)).rejects.toMatchObject({
      code: 'unsupported-parameter',
      ambiguousBilled: false,
    })
  })

  it('rejects missing credentials before any billed call', async () => {
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    vi.stubEnv('VERTEX_PROJECT_ID', '')
    await expect(fixture.run(() => vertexGeminiClient(model, body))).rejects.toMatchObject({
      code: 'client-unavailable',
      ambiguousBilled: false,
    })
    expect(() => createGeminiApiClient(' ')).toThrow(
      expect.objectContaining({ code: 'client-unavailable', ambiguousBilled: false }),
    )
  })

  it('reports rate limits without retrying or surfacing provider text', async () => {
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    fixture.agent
      .get(apiOrigin)
      .intercept({ method: 'POST', path: apiPath })
      .reply(429, { error: 'private' }, { headers: { 'retry-after': '3' } })
    const client = createGeminiApiClient('synthetic-key')
    await expect(fixture.run(() => client(model, body))).rejects.toMatchObject({
      code: 'rate-limited',
      status: 429,
      retryClass: 'transient',
      retryAfterMs: 3000,
      message: expect.not.stringContaining('private'),
    })
  })

  it.each([
    [400, 'invalid-request', 'permanent'],
    [401, 'authentication', 'permanent'],
    [403, 'permission', 'permanent'],
    [503, 'server-error', 'permanent'],
  ] as const)(
    'classifies HTTP %i before the caller decides whether to retry',
    async (status, code, retryClass) => {
      const fixture = createVertexHttpFixture({ authenticationResponses: false })
      fixture.agent.get(apiOrigin).intercept({ method: 'POST', path: apiPath }).reply(status)
      const client = createGeminiApiClient('synthetic-key')
      await expect(fixture.run(() => client(model, body))).rejects.toMatchObject({
        code,
        retryClass,
        status,
      })
    },
  )

  it('marks a broken successful response as potentially billed', async () => {
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    fixture.agent.get(apiOrigin).intercept({ method: 'POST', path: apiPath }).reply(200, '{')
    const client = createGeminiApiClient('synthetic-key')
    await expect(fixture.run(() => client(model, body))).rejects.toMatchObject({
      code: 'invalid-response',
      ambiguousBilled: true,
    })
  })

  it('prevents a second charge after a lost response', async () => {
    const fixture = createVertexHttpFixture({ authenticationResponses: false })
    fixture.agent
      .get(apiOrigin)
      .intercept({ method: 'POST', path: apiPath })
      .replyWithError(new Error('connection lost'))
    const client = createGeminiApiClient('synthetic-key')
    await expect(fixture.run(() => client(model, body))).rejects.toMatchObject({
      code: 'connection',
      retryClass: 'permanent',
      ambiguousBilled: true,
    })
  })

  it('preserves cancellation before dispatch', async () => {
    const reason = new Error('cancelled')
    const client = createGeminiApiClient('synthetic-key')
    await expect(client(model, body, { signal: AbortSignal.abort(reason) })).rejects.toBe(reason)
  })
})
