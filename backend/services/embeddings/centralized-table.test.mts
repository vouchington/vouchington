import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { insertCentralizedEmbeddingsBulk } from './centralized-table.mts'
import { EMBEDDING_DIMENSION } from './config.mts'
import { lookupExistingEmbeddings } from './lookup.mts'

describe('insertCentralizedEmbeddingsBulk', () => {
  it('fills a missing token count in a later bulk write without replacing the stored vector', async () => {
    const hash = randomBytes(32)
    const original = new Array<number>(EMBEDDING_DIMENSION).fill(0.5)
    await insertCentralizedEmbeddingsBulk([{ content_sha256: hash, embedding: original }])
    await insertCentralizedEmbeddingsBulk([
      {
        content_sha256: hash,
        embedding: new Array<number>(EMBEDDING_DIMENSION).fill(0.25),
        input_token_count: 7,
      },
    ])

    const stored = (await lookupExistingEmbeddings([hash])).get(hash.toString('hex'))
    expect(stored?.input_token_count).toBe(7)
    expect(stored?.embedding).toEqual(original)
  })
})
