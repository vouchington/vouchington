import {
  listPendingImageQuarantinePage,
  processPendingImageQuarantinePage,
} from './delete-flagged.mts'

/** Select one global bounded page; the same consumer owns every quarantine attempt. */
export async function reconcilePendingImageQuarantines(options?: {
  enqueueContinuation?: (data: { sha256Hex: string; afterId: string }) => Promise<unknown>
}): Promise<{ reconciled: number }> {
  return processPendingImageQuarantinePage(await listPendingImageQuarantinePage(), options)
}
