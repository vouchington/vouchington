import { read } from '@data-stores/psql'
import { MAX_BATCH_RECORDS } from '@services/embeddings/batch/input-size-limits'
import { parseGcsPrefix } from './gcs.mts'

/** The uploaded manifest survives entity deletion and preserves full-content hashes after clipping. */
export async function getBatchManifestSource(batchId: string) {
  const { rows } = await read<{
    records: number
    data: { manifestGcsUri?: string }
  }>(
    '/* getBatchManifestSource */ SELECT records, data FROM gemini_embedding_batches WHERE id = $1',
    [batchId],
  )
  const batch = rows[0]
  if (!batch?.data.manifestGcsUri || batch.records < 1 || batch.records > MAX_BATCH_RECORDS)
    throw new Error('Vertex batch has no valid submitted manifest')
  return { key: parseGcsPrefix(batch.data.manifestGcsUri), records: batch.records }
}
