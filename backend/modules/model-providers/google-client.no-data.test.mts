import { describe, expect, it, vi } from 'vitest'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { createGeminiApiClient, vertexGeminiClient } from './google-client.mts'

const model = 'synthetic-model'
const body = { contents: [{ role: 'user', parts: [{ text: 'hello' }] }] }
const apiOrigin = 'https://generativelanguage.googleapis.com'
const apiPath = '/v1beta/models/synthetic-model:generateContent'

describe('Gemini HTTP transport', () => {
  it('sends platform calls to Vertex US with the federated bearer token', async () => {
    const fixture = createVertexHttpFixture()
    fixture.agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({
        method: 'POST',
        path: '/v1/projects/synthetic-project/locations/us/publishers/google/models/synthetic-model:generateContent',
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
      retryClass: 'permanent',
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
    await expect(client(model, body, AbortSignal.abort(reason))).rejects.toBe(reason)
  })
})
