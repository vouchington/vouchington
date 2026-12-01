import { randomUUID } from 'node:crypto'
import { mintUuidv7 } from '@modules/utils/ids'
import { describe, expect, it } from 'vitest'
import { getGeminiEmbeddingBatchMissingForeignKeyCode } from '../../../test-helpers/data-stores/psql/schema-ingestion-relations.mts'

describe('gemini embedding batch foreign keys', () => {
  it('rejects a batch whose url or crawl does not exist', async () => {
    const missing = randomUUID()
    await expect(
      getGeminiEmbeddingBatchMissingForeignKeyCode('url_id', mintUuidv7(), missing),
    ).resolves.toBe('23503')
    await expect(
      getGeminiEmbeddingBatchMissingForeignKeyCode('crawl_id', mintUuidv7(), missing),
    ).resolves.toBe('23503')
  })
})
