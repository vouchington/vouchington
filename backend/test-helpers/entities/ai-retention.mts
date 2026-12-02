import { createHash, randomUUID } from 'node:crypto'
import {
  beginTransaction,
  write,
  type QueryOptions,
  type TransactionQuery,
} from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 } from 'uuid'
import { withTestOwnedPostgresWait } from '../postgres-client-lock-observer.mts'
import { getTestPostgresBackendProcessId } from '../postgres-lock-wait.mts'

const ZERO_VECTOR = `[${Array(1_536).fill(0).join(',')}]`

export async function insertTextEmbeddingForRetentionTest(
  query: TransactionQuery,
  updatedAt: Date,
): Promise<string> {
  const hash = createHash('sha256').update(randomUUID()).digest('hex')
  await query(
    `/* insertTextEmbeddingForRetentionTest */
    INSERT INTO gemini_embedding_2_embeddings
      (content_sha256, embedding, updated_at)
    VALUES (decode($1, 'hex'), $2::halfvec(1536), $3)`,
    [hash, ZERO_VECTOR, updatedAt],
  )
  return hash
}

export async function seedTextEmbeddingRetentionCapacityForTest(
  options: {
    prefix: string
    olderCount: number
    eligibleCount: number
    freshCount: number
    lowerBoundDate: Date
    now: Date
  } & QueryOptions,
): Promise<void> {
  const { prefix, olderCount, eligibleCount, freshCount, lowerBoundDate, now } = options
  await write(
    sql`
    /* seedTextEmbeddingRetentionCapacity */
    INSERT INTO gemini_embedding_2_embeddings (content_sha256, embedding, updated_at)
    SELECT digest(${prefix}::text || ':' || n, 'sha256'), ${ZERO_VECTOR}::halfvec(1536),
      CASE
        WHEN n <= ${olderCount} THEN ${lowerBoundDate}::timestamptz - interval '1 day'
        WHEN n > ${olderCount + eligibleCount} THEN ${now}::timestamptz - interval '1 day'
        ELSE ${lowerBoundDate}::timestamptz + n * interval '1 second'
      END
    FROM generate_series(1, ${olderCount + eligibleCount + freshCount}::int) AS input(n)
    ON CONFLICT (content_sha256) DO NOTHING
  `,
    options,
  )
}

export async function refreshTextEmbeddingDuringRetentionForTest<T>(
  hash: string,
  operation: () => Promise<T>,
): Promise<T> {
  await using refresh = await beginTransaction()
  await refresh(
    `/* refreshTextEmbeddingDuringRetentionForTest */
    UPDATE gemini_embedding_2_embeddings
    SET input_token_count = 1
    WHERE content_sha256 = decode($1, 'hex') AND input_token_count IS NULL`,
    [hash],
  )
  return await withTestOwnedPostgresWait(
    {
      holderProcessId: await getTestPostgresBackendProcessId(refresh),
      pool: 'write',
      lock: { kind: 'transaction' },
      queryMarker: 'deleteTextEmbeddingRetentionPage',
      releaseHolder: () => refresh[Symbol.asyncDispose](),
    },
    async waitForLock => {
      const pending = operation()
      await waitForLock(pending)
      await refresh.commit()
      return pending
    },
  )
}

export async function textEmbeddingExistsForRetentionTest(
  query: TransactionQuery,
  hash: string,
): Promise<boolean> {
  const { rows } = await query(
    `/* textEmbeddingExistsForRetentionTest */
    SELECT 1 FROM gemini_embedding_2_embeddings
    WHERE content_sha256 = decode($1, 'hex')`,
    [hash],
  )
  return rows.length > 0
}

export async function insertEmbeddingBatchForRetentionTest(
  query: TransactionQuery,
  terminalAt: Date | null,
  jobType: 'topics' | 'posts' = 'topics',
): Promise<string> {
  const id = v7()
  await query(
    `/* insertEmbeddingBatchForRetentionTest */
    INSERT INTO gemini_embedding_batches
      (id, model_id, job_type, submitted_at, completed_at)
    VALUES ($1, 'test-retention', $3::gemini_embedding_batch_job_types, CURRENT_TIMESTAMP, $2)`,
    [id, terminalAt, jobType],
  )
  return id
}

export async function embeddingBatchExistsForRetentionTest(
  query: TransactionQuery,
  id: string,
): Promise<boolean> {
  const { rows } = await query(
    `/* embeddingBatchExistsForRetentionTest */
    SELECT 1 FROM gemini_embedding_batches WHERE id = $1`,
    [id],
  )
  return rows.length > 0
}
