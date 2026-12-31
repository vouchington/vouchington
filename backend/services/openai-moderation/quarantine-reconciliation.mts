import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { deleteFlaggedImage } from './delete-flagged.mts'
import {
  listPendingFlaggedHashDeletionPage,
  listPendingImageQuarantinePage,
} from './quarantine-page.mts'

/**
 * Finishes bounded pages of pending quarantine copies and unfinished flagged-hash deletions. A row
 * that fails does not stop the rows after it; the failures are thrown together at the end.
 */
export async function reconcilePendingImageQuarantines(options?: {
  enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
  /** Limits both pages to these images. */
  imageIds?: readonly string[]
}): Promise<{ reconciled: number }> {
  const scope = options?.imageIds ? { imageIds: options.imageIds } : {}
  const [quarantineRows, flaggedHashRows] = await Promise.all([
    listPendingImageQuarantinePage(scope),
    listPendingFlaggedHashDeletionPage(scope),
  ])
  // Commit both pages before any transfer or deletion can fail or time out.
  const selectedIds = [...quarantineRows, ...flaggedHashRows].map(row => row.id)
  if (selectedIds.length === 0) return { reconciled: 0 }
  await write(sql`/* markFlaggedRecoveryAttempts */
    UPDATE images SET flagged_recovery_attempted_at = NOW()
    WHERE id = ANY(${selectedIds}::uuid[])
  `)
  // One image stands for each unfinished hash: deleting it removes every copy.
  const imageIdByHash = new Map<string, string>()
  for (const { id, sha_256 } of flaggedHashRows) {
    const hash = sha_256.toString('hex')
    if (!imageIdByHash.has(hash)) imageIdByHash.set(hash, id)
  }
  const errors: unknown[] = []
  let reconciled = 0
  for (const id of new Set([...quarantineRows.map(row => row.id), ...imageIdByHash.values()])) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- bounded pages; one at a time avoids duplicate quarantine transfers of the same file
      if (await deleteFlaggedImage(id, options)) reconciled++
    } catch (err) {
      errors.push(err)
    }
  }
  if (errors.length > 0) throw new AggregateError(errors, 'Flagged image recovery failed')
  return { reconciled }
}
