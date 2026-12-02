import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction, write } from '@data-stores/psql'
import { cleanupTextEmbeddingCache } from '@services/data-retention/cleanup-text-embeddings'
import { DATA_RETENTION_MAX_VALUES } from '@services/data-retention/config'
import { seedTextEmbeddingRetentionCapacityForTest } from '@voucha/test-helpers/entities/ai-retention'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const pageSize = DATA_RETENTION_MAX_VALUES.ai_retention_page_size
const excludedRows = 9_000
const totalRows = excludedRows * 2 + pageSize + 1
const lowerBoundDate = new Date('2075-02-01T00:00:00Z')
const now = new Date('2075-06-01T00:00:00Z')

export async function runTextEmbeddingRetentionCapacityScenario(): Promise<void> {
  const scenario = 'text-embedding-retention-at-cap'
  const queryName = 'deleteTextEmbeddingRetentionPage'
  const prefix = randomUUID()
  try {
    await using transaction = await beginTransaction()
    const seedRows = () =>
      seedTextEmbeddingRetentionCapacityForTest({
        prefix,
        query: transaction,
        olderCount: excludedRows,
        eligibleCount: pageSize + 1,
        freshCount: excludedRows,
        lowerBoundDate,
        now,
      })

    const survivingOrdinals = async () => {
      const { rows } = await transaction<{ n: number }>(sql`
      /* inspectTextEmbeddingRetentionCapacity */
      SELECT input.n FROM generate_series(1, ${totalRows}::int) AS input(n)
      JOIN gemini_embedding_2_embeddings embedding
        ON embedding.content_sha256 = digest(${prefix}::text || ':' || input.n, 'sha256')
      ORDER BY input.n
    `)
      return rows.map(row => row.n)
    }

    await seedRows()
    await transaction(
      '/* analyzeTextEmbeddingRetentionCapacity */ ANALYZE gemini_embedding_2_embeddings',
    )
    registerScenarioContract(scenario, {
      expectations: [
        // The custom plan visits the 501-row eligible range twice and returns 500 deletes.
        {
          kind: 'maxProcessedRows',
          relation: 'gemini_embedding_2_embeddings',
          max: 3 * pageSize + 2,
        },
        { kind: 'maxInputRows', nodeType: 'Sort', max: pageSize + 1 },
      ],
      seededRows: { gemini_embedding_2_embeddings: totalRows },
    })
    const expectedSurvivors = [
      ...Array.from({ length: excludedRows }, (_, i) => i + 1),
      ...Array.from({ length: excludedRows + 1 }, (_, i) => i + excludedRows + pageSize + 1),
    ]
    const options = { lowerBoundDate, now, batchSize: pageSize, maxBatches: 1, query: transaction }
    await runAndCapture(
      scenario,
      async () => {
        const first = await cleanupTextEmbeddingCache(options)
        assert.deepEqual(first, { deleted: pageSize, hasMore: true, continuation: null })
        assert.deepEqual(await survivingOrdinals(), expectedSurvivors)
      },
      undefined,
      queryName,
      { afterCapture: seedRows, transaction },
    )
    const next = await cleanupTextEmbeddingCache({ ...options, maxBatches: 2 })
    assert.deepEqual(next, { deleted: pageSize + 1, hasMore: false, continuation: null })
    assert.deepEqual(
      await survivingOrdinals(),
      expectedSurvivors.filter(n => n !== excludedRows + pageSize + 1),
    )
  } finally {
    await write(
      '/* restoreTextEmbeddingRetentionCapacityStats */ ANALYZE gemini_embedding_2_embeddings',
    )
  }
}
