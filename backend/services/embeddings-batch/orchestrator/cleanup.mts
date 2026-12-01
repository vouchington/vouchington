import { write } from '@data-stores/psql'

export const cleanupBatchMembership = async (batchId: string): Promise<void> => {
  await write(
    `/* cleanupBatchMembership */
    -- no-mistakes-bound postgres-bounded-statements rows<=1000000: A batch holds at most max_requests_per_file entity rows (hard max 1000000); the delete targets only that batch.
    DELETE FROM gemini_embedding_batch_entities
    WHERE batch_id = $1
  `,
    [batchId],
  )
}

export { stopVertexBatch } from '../provider.mts'
