import { EMBEDDING_TABLES } from '@services/embeddings/config'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { applyBatchUpdates } from './save.mts'
import { embeddingCopyFile } from '@voucha/test-helpers/embedding-copy-file'
import { randomBytes, randomUUID } from 'node:crypto'
import { makeRandomEmbedding } from '@voucha/test-helpers'
import { describe, expect, it } from 'vitest'

describe('applyBatchUpdates', () => {
  it('locks and updates the same IDs for every single-key embedding table', async () => {
    for (const table of EMBEDDING_TABLES) {
      if (table === 'crawl_chunks') continue
      const ids = [randomUUID(), randomUUID()]
      const file = await embeddingCopyFile(
        table,
        ids.map(entity_id => ({
          entity_id,
          content_sha256: randomBytes(32),
          embedding: makeRandomEmbedding(),
          input_token_count: 7,
        })),
      )
      const queries = await captureScopedTestQueries(() => applyBatchUpdates(table, file))
      const locks = queries.filter(q => q.text.includes('applyBatchUpdates lockRows'))
      const writes = queries.filter(q => q.text.includes('applyBatchUpdates */ UPDATE'))
      expect(locks).toHaveLength(1)
      expect(writes).toHaveLength(1)
      expect(locks[0]!.text).toContain(`SELECT id FROM ${table}`)
      expect(locks[0]!.values).toEqual([ids])
      const { text, values } = writes[0]!
      expect(text).toContain(`UPDATE ${table} AS entity`)
      expect(text.includes('entity.deleted_at IS NULL')).toBe(table === 'topics')
      expect(text.includes('entity.merged_into_topic_id IS NULL')).toBe(table === 'topics')
      expect(values).toEqual([ids])
    }
  })
})
