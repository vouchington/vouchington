import { getEmbeddingReconciliationPageSize } from '@services/embeddings/batch/config'
import { beginTransaction } from '@data-stores/psql'
import { decodeScopedUuidCursor, encodeScopedUuidCursor } from '@modules/pagination'
import { EMBEDDING_COLUMNS } from '@services/embeddings/config'
import {
  lockReconciliationRows,
  updateReconciliationRows,
  type ReconciliationTable,
} from './reconcile-existing-writes.mts'

export type EmbeddingReconciliationPage = {
  updatedIds: string[]
  scannedCount: number
  nextCursor: string | null
}

export type EmbeddingReconciliationOptions = {
  after?: string
  limit?: number
  ids?: readonly string[]
}

export async function copyExistingEmbeddings(
  tableName: ReconciliationTable,
  options: EmbeddingReconciliationOptions = {},
): Promise<EmbeddingReconciliationPage> {
  if (tableName !== 'posts' && tableName !== 'topics' && tableName !== 'rss_feed_items') {
    throw new Error(`Invalid table name: ${String(tableName)}`)
  }
  const configuredPageSize = getEmbeddingReconciliationPageSize()
  const requestedLimit = options.limit ?? configuredPageSize
  if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1) {
    throw new Error('Invalid embedding reconciliation page size')
  }
  const limit = Math.min(requestedLimit, configuredPageSize)
  if (options.ids?.length === 0) return { updatedIds: [], scannedCount: 0, nextCursor: null }
  const scope = `embedding-reconciliation:${tableName}:id-asc`
  const afterId =
    options.after !== undefined
      ? decodeScopedUuidCursor(options.after, scope, 'Invalid embedding reconciliation cursor').id
      : null

  await using query = await beginTransaction()
  const parameters: unknown[] = []
  const cursorClause = afterId ? `AND id > $${parameters.push(afterId)}::uuid` : ''
  const idClause = options.ids ? `AND id = ANY($${parameters.push(options.ids)}::uuid[])` : ''
  const limitParameter = `$${parameters.push(limit)}`

  // The index-compatible candidate page is fixed before cache, deletion, batch-lock,
  // and row-lock checks. Every candidate advances the cursor, even if no copy occurs.
  const { rows: candidates } = await query<{ id: string }>(
    `/* copyExistingEmbeddings candidates */
      SELECT id FROM ${tableName}
      WHERE (
        ${EMBEDDING_COLUMNS.input_sha256} IS NULL
        OR ${EMBEDDING_COLUMNS.input_sha256} != ${EMBEDDING_COLUMNS.content_sha256}
      )
      ${cursorClause}
      ${idClause}
      ORDER BY id
      LIMIT ${limitParameter}`,
    parameters,
  )
  const candidateIds = candidates.map(row => row.id)
  const scannedCount = candidateIds.length
  const nextCursor =
    scannedCount === limit ? encodeScopedUuidCursor(candidateIds[scannedCount - 1]!, scope) : null
  if (scannedCount === 0) {
    await query.commit()
    return { updatedIds: [], scannedCount, nextCursor }
  }

  const lockedIds = await lockReconciliationRows(query, tableName, candidateIds)
  if (lockedIds.length === 0) {
    await query.commit()
    return { updatedIds: [], scannedCount, nextCursor }
  }

  const updatedIds = await updateReconciliationRows(query, tableName, lockedIds)

  await query.commit()
  return { updatedIds, scannedCount, nextCursor }
}
