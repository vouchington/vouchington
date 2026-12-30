import {
  processPendingFlaggedHashDeletionPage,
  processPendingImageQuarantinePage,
} from './delete-flagged.mts'
import {
  listPendingFlaggedHashDeletionPage,
  listPendingImageQuarantinePage,
} from './quarantine-page.mts'

/** Select bounded pending quarantine and unfinished flagged-hash deletion pages for recovery. */
export async function reconcilePendingImageQuarantines(options?: {
  enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
}): Promise<{ reconciled: number }> {
  const [quarantineRows, flaggedHashRows] = await Promise.all([
    listPendingImageQuarantinePage(),
    listPendingFlaggedHashDeletionPage(),
  ])
  const quarantineResult = await processPendingImageQuarantinePage(quarantineRows, options)
  const flaggedResult = await processPendingFlaggedHashDeletionPage(flaggedHashRows, options)
  return { reconciled: quarantineResult.reconciled + flaggedResult.reconciled }
}
