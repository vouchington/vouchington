import { afterEach, describe, expect, it, vi } from 'vitest'
import { estimateTokens } from '@modules/utils'
import { MockAgent, withMockAgentDefaultFetchForTest } from '@voucha/test-helpers/provider-http'
import { buildEmbeddingContent, createEmbedding } from './request.mts'
import { logger } from '@ts-shared/utils/logger'

const vector = new Array(1536).fill(0.125)

function expectWellFormedUnicode(value: string) {
  expect(value).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u)
  expect(value).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u)
}

function mockVertexIdentity(agent: MockAgent) {
  vi.stubEnv('AWS_PROFILE', undefined)
  vi.stubEnv('AWS_DEFAULT_PROFILE', undefined)
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIATESTGEMINI')
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'synthetic-secret')
  vi.stubEnv('AWS_SESSION_TOKEN', 'synthetic-session')
  vi.stubEnv('AWS_REGION', 'us-west-2')
  vi.stubEnv('VERTEX_LOCATION', 'us')
  vi.stubEnv('VERTEX_PROJECT_ID', 'synthetic-project')
  vi.stubEnv('VERTEX_PROJECT_NUMBER', '123456')
  vi.stubEnv('VERTEX_WIF_POOL_ID', 'synthetic-pool')
  vi.stubEnv('VERTEX_WIF_PROVIDER_ID', 'synthetic-provider')
  vi.stubEnv('VERTEX_SERVICE_ACCOUNT_EMAIL', 'embeddings@example.iam.gserviceaccount.com')
  agent
    .get('https://sts.googleapis.com')
    .intercept({ method: 'POST', path: '/v1/token' })
    .reply(200, {
      access_token: 'synthetic-federated-token',
      expires_in: 3600,
      token_type: 'Bearer',
    })
    .persist()
  agent
    .get('https://iamcredentials.googleapis.com')
    .intercept({ method: 'POST', path: /:generateAccessToken$/ })
    .reply(200, {
      accessToken: 'synthetic-vertex-token',
      expireTime: '2099-01-01T00:00:00Z',
    })
    .persist()
}

describe('Vertex embedding HTTP boundary', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('includes the real document title and bounds the complete Unicode prompt estimate', () => {
    const title = 'Document title '.repeat(40).trimEnd()
    const body = '漢字🙂 article text '.repeat(1_800)
    const content = buildEmbeddingContent(body, 'document', title).parts[0]!.text

    expect(content).toContain(`title: ${title.trimEnd()} | text: `)
    expect(content).not.toContain('title: none')
    expect(estimateTokens(content)).toBeLessThanOrEqual(7_680)
    expectWellFormedUnicode(content)
    expect(content.length).toBeLessThan('title: '.length + title.length + body.length)
    expect(buildEmbeddingContent('body').parts[0]!.text).toBe('title: none | text: body')

    const query = buildEmbeddingContent('query🙂 '.repeat(4_000), 'query').parts[0]!.text
    expect(query.startsWith('task: search result | query: ')).toBe(true)
    expect(estimateTokens(query)).toBeLessThanOrEqual(7_680)
  })

  it('normalizes lone surrogate inputs to the same UTF-8 text PostgreSQL stores', () => {
    expect(buildEmbeddingContent('body\udfff', 'document', 'title\ud800').parts[0]!.text).toBe(
      'title: title\ufffd | text: body\ufffd',
    )
  })

  it('preserves a document title when an unusually long title consumes the budget', () => {
    const content = buildEmbeddingContent('body', 'document', '🙂'.repeat(15_500)).parts[0]!.text

    expect(content).toMatch(/^title: 🙂+ \| text: /u)
    expect(estimateTokens(content)).toBeLessThanOrEqual(7_680)
    expectWellFormedUnicode(content)
  })

  it('exchanges AWS identity and embeds queries with reduced dimensions', async () => {
    const agent = new MockAgent()
    agent.disableNetConnect()
    mockVertexIdentity(agent)
    agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({
        method: 'POST',
        path: '/v1/projects/synthetic-project/locations/us/publishers/google/models/gemini-embedding-2:embedContent',
        body: JSON.stringify({
          content: { parts: [{ text: 'task: search result | query: synthetic query' }] },
          embedContentConfig: { outputDimensionality: 1536 },
        }),
        headers: { authorization: 'Bearer synthetic-vertex-token' },
      })
      .reply(200, { embedding: { values: vector }, usageMetadata: { promptTokenCount: 4 } })
    try {
      await withMockAgentDefaultFetchForTest(agent, async () => {
        await expect(createEmbedding('synthetic query', { entityType: 'search' })).resolves.toEqual(
          { embedding: vector, tokens: 4 },
        )
      })
      expect(
        agent
          .pendingInterceptors()
          .filter(item => item.origin === 'https://aiplatform.us.rep.googleapis.com'),
      ).toEqual([])
    } finally {
      await agent.close()
    }
  })

  it('threads the public document title to the actual Vertex HTTP request', async () => {
    const agent = new MockAgent()
    agent.disableNetConnect()
    mockVertexIdentity(agent)
    agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({
        method: 'POST',
        path: /:embedContent$/,
        body: JSON.stringify({
          content: { parts: [{ text: 'title: Actual document | text: Document body' }] },
          embedContentConfig: { outputDimensionality: 1536 },
        }),
      })
      .reply(200, { embedding: { values: vector }, usageMetadata: { promptTokenCount: 9 } })
    try {
      await withMockAgentDefaultFetchForTest(agent, async () => {
        await expect(
          createEmbedding('Document body', {
            entityType: 'post',
            intent: 'document',
            title: 'Actual document',
          }),
        ).resolves.toEqual({ embedding: vector, tokens: 9 })
      })
      expect(
        agent
          .pendingInterceptors()
          .filter(item => item.origin === 'https://aiplatform.us.rep.googleapis.com'),
      ).toEqual([])
    } finally {
      await agent.close()
    }
  })

  it('rejects provider errors and missing vectors', async () => {
    const agent = new MockAgent()
    agent.disableNetConnect()
    mockVertexIdentity(agent)
    agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'POST', path: /:embedContent$/ })
      .reply(400, { error: 'invalid input' })
    agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'POST', path: /:embedContent$/ })
      .reply(200, {})
    try {
      await withMockAgentDefaultFetchForTest(agent, async () => {
        await expect(createEmbedding('document')).rejects.toThrow(
          'Vertex embedding request failed (400)',
        )
        await expect(createEmbedding('document')).rejects.toThrow('did not include an embedding')
      })
    } finally {
      await agent.close()
    }
  })

  it('accepts and records provider truncation for a long multilingual document', async () => {
    const agent = new MockAgent()
    agent.disableNetConnect()
    mockVertexIdentity(agent)
    const warning = vi.spyOn(logger, 'warn')
    const body = '漢字🙂'.repeat(2_500)
    agent
      .get('https://aiplatform.us.rep.googleapis.com')
      .intercept({ method: 'POST', path: /:embedContent$/ })
      .reply(200, {
        embedding: { values: vector },
        usageMetadata: { promptTokenCount: '8192' },
        truncated: true,
      })
    try {
      await withMockAgentDefaultFetchForTest(agent, async () => {
        await expect(
          createEmbedding(body, {
            entityType: 'post',
            intent: 'document',
            title: 'Multilingual document',
          }),
        ).resolves.toEqual({ embedding: vector, tokens: 8192 })
      })
      expect(warning).toHaveBeenCalledExactlyOnceWith('Truncated embedding input', {
        event: 'vertex_embedding_input_truncated',
        model: 'gemini-embedding-2',
        entity_type: 'post',
        invocation: 'single',
      })
      expect(
        agent
          .pendingInterceptors()
          .filter(item => item.origin === 'https://aiplatform.us.rep.googleapis.com'),
      ).toEqual([])
    } finally {
      warning.mockRestore()
      await agent.close()
    }
  })
  it('fails blank project configuration and honors an already-aborted caller before authentication', async () => {
    const agent = new MockAgent()
    agent.disableNetConnect()
    mockVertexIdentity(agent)
    try {
      await withMockAgentDefaultFetchForTest(agent, async () => {
        const reason = new Error('synthetic caller cancellation')
        await expect(
          createEmbedding('query', {
            entityType: 'search',
            abortSignal: AbortSignal.abort(reason),
          }),
        ).rejects.toBe(reason)
        vi.stubEnv('VERTEX_PROJECT_ID', '')
        await expect(createEmbedding('query')).rejects.toThrow('VERTEX_PROJECT_ID is required')
      })
    } finally {
      await agent.close()
    }
  })
})
