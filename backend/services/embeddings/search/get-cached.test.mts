import { createHash } from 'node:crypto'
import { createEmbeddingDocumentHash } from '@voucha/types/embedding-content'
import {
  rejectPostgresReadForTest,
  rejectPostgresWriteForTest,
} from '@voucha/test-helpers/injected-failures'
import { insertCentralizedEmbeddingsBulk } from '../centralized-table.mts'
import { lookupExistingEmbeddings } from '../lookup.mts'
import { embeddingBloomFilter } from '../bloom-filter/bloom-filter.mts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVertexHttpFixture } from '@voucha/test-helpers/vertex-http'
import { getCachedSearchEmbedding, searchEmbeddingCache } from './get-cached.mts'

const embedding = new Array(1536).fill(0.125)

describe('cached Vertex query embeddings', () => {
  afterEach(() => vi.restoreAllMocks())
  it('bounds the Vertex request to six seconds', async () => {
    const fixture = createVertexHttpFixture()
    const received = fixture.embeddingResponse(embedding, 5)
    const timeout = vi.spyOn(AbortSignal, 'timeout')
    await fixture.run(async () => {
      await expect(getCachedSearchEmbedding(`bounded-${crypto.randomUUID()}`)).resolves.toEqual(
        embedding,
      )
    })
    expect(timeout).toHaveBeenCalledWith(6000)
    expect(received).toHaveBeenCalledOnce()
  })
  it('normalizes equivalent queries and serves one paid HTTP request', async () => {
    const fixture = createVertexHttpFixture()
    const received = fixture.embeddingResponse(embedding, 5)
    const query = `cache-${crypto.randomUUID()}`
    await fixture.run(async () => {
      expect(await getCachedSearchEmbedding(`  ${query.toUpperCase()}  `)).toEqual(embedding)
      expect(await getCachedSearchEmbedding(query)).toEqual(embedding)
    })
    expect(received).toHaveBeenCalledOnce()
  })
})

function queryHash(query: string) {
  return createHash('sha256').update(`task: search result | query: ${query}`).digest()
}

describe('Postgres query embeddings', () => {
  it('refills Valkey after eviction without another Vertex call', async () => {
    const query = crypto.randomUUID()
    const fixture = createVertexHttpFixture()
    const received = fixture.embeddingResponse(embedding, 5)
    await fixture.run(async () => {
      expect(await getCachedSearchEmbedding(query)).toEqual(embedding)
      await searchEmbeddingCache.delete(queryHash(query).toString('hex'))
      expect(await searchEmbeddingCache.get(queryHash(query).toString('hex'))).toBeNull()
      expect(await getCachedSearchEmbedding(`  ${query.toUpperCase()}`)).toEqual(embedding)
      expect(await searchEmbeddingCache.get(queryHash(query).toString('hex'))).toEqual(embedding)
    })
    expect(received).toHaveBeenCalledOnce()
  })

  it('stores separate query and document vectors for identical text', async () => {
    const query = crypto.randomUUID()
    const document = createEmbeddingDocumentHash(query)
    const original = new Array<number>(1536).fill(0.5)
    await insertCentralizedEmbeddingsBulk([{ content_sha256: document, embedding: original }])
    const fixture = createVertexHttpFixture()
    fixture.embeddingResponse(embedding, 5)
    await fixture.run(async () => {
      expect(await getCachedSearchEmbedding(query)).toEqual(embedding)
    })
    const hash = queryHash(query)
    const rows = await lookupExistingEmbeddings([document, hash])
    expect(rows.get(document.toString('hex'))?.embedding).toEqual(original)
    expect(rows.get(hash.toString('hex'))).toMatchObject({ embedding, input_token_count: 5 })
  })

  it.each(['read', 'write'])('answers after a failed Postgres %s', async operation => {
    const query = crypto.randomUUID()
    const fixture = createVertexHttpFixture()
    fixture.embeddingResponse(embedding, 5)
    const rejected = vi.fn<() => boolean>(() => true)
    const error = new Error('embedding cache unavailable')
    if (operation === 'read')
      await embeddingBloomFilter.addOrThrow([queryHash(query).toString('hex')])
    const restore =
      operation === 'read'
        ? rejectPostgresReadForTest('/* lookupExistingEmbeddings */', error, rejected)
        : rejectPostgresWriteForTest('/* insertCentralizedEmbedding */', error, rejected)
    try {
      await fixture.run(async () => {
        expect(await getCachedSearchEmbedding(query)).toEqual(embedding)
      })
      expect(rejected).toHaveBeenCalledOnce()
      expect(await searchEmbeddingCache.get(queryHash(query).toString('hex'))).toEqual(embedding)
    } finally {
      restore()
    }
  })
})
