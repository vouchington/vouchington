import { recordReconciledSurfaceMatches } from '@services/copyright-notices/staydown-matches'
import type { ReconcileEntityData } from '@queues/entity-listeners/types'

export async function reconcileEntityBatches(
  batches: AsyncIterable<ReconcileEntityData[]>,
  reconcileEntity: (data: ReconcileEntityData) => Promise<void>,
  options: {
    hasMore: () => boolean
    initialAfter?: ReconcileEntityData
    onMore: (after?: ReconcileEntityData) => Promise<unknown>
    enqueueReportingDays: (candidates: ReconcileEntityData[]) => Promise<unknown>
  },
): Promise<{ reconciled: number; hasMore: boolean }> {
  let reconciled = 0
  let after = options.initialAfter
  let lastProcessed = after
  // The existing raw candidate-run cap also bounds this invocation-local map.
  const reportingDays = new Map<string, ReconcileEntityData>()
  try {
    for await (const batch of batches) {
      const communityIds: string[] = []
      const linkIds: string[] = []
      for (const row of batch) {
        if (row.entityType === 'community') communityIds.push(row.entityId)
        if (row.entityType === 'profile_link') linkIds.push(row.entityId)
      }
      // no-mistakes-disable-next-line query-reached-per-item: one statement checks every community and link on a bounded page, before the checkpoint advances
      await recordReconciledSurfaceMatches(communityIds, linkIds)
      for (const candidate of batch) {
        if (
          candidate.entityType === 'reporting_growth' ||
          candidate.entityType === 'reporting_workload'
        ) {
          // The cursor stream is ordered, so the last tuple is this day's latest source revision.
          reportingDays.set(`${candidate.entityType}:${candidate.entityId}`, candidate)
        } else {
          // oxlint-disable-next-line no-await-in-loop -- the checkpoint must not outrun any entity side effect
          await reconcileEntity(candidate)
        }
        lastProcessed = candidate
        if (reportingDays.size === 0) after = candidate
        reconciled += 1
      }
    }
    if (reportingDays.size > 0) await options.enqueueReportingDays([...reportingDays.values()])
    after = lastProcessed
  } catch (err) {
    if (after || reportingDays.size > 0) await options.onMore(after)
    throw err
  }
  const hasMore = options.hasMore()
  if (hasMore) await options.onMore(after)
  return { reconciled, hasMore }
}
