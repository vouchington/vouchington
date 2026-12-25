import { createReportIntegrityFlag } from '@services/report-integrity/create-flag'
import { detectMassReportCampaign } from '@services/report-integrity/detect'
import { listPendingReportEntityPage } from '@services/report-integrity/backfill'
import {
  enqueueContinueBackfillReportIntegrity,
  enqueueReportIntegrityCheckBatch,
} from '@queues/vote-aggregation/enqueues/report-integrity'
import onError from '@modules/on-error'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import type {
  BackfillReportIntegrityData,
  ProcessReportIntegrityCheckData,
} from '@queues/vote-aggregation/enqueues/types-report-integrity'

export async function processReportIntegrityCheck(
  data: ProcessReportIntegrityCheckData,
): Promise<void> {
  try {
    const { entityType, entityId } = data

    const result = await detectMassReportCampaign(entityType, entityId, new Date())

    if (result.flagged) {
      await createReportIntegrityFlag(
        entityType,
        entityId,
        result.reporter_count,
        result.new_account_reporter_percent,
        result.details,
        result.reporter_user_ids,
      )
    }
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
    throw err
  }
}

/** Enqueues one bounded page of integrity checks, then continues from the last inspected report id. */
export async function processBackfillReportIntegrity(
  data: BackfillReportIntegrityData = {},
  reportIds: readonly string[] | undefined = data.reportIds,
): Promise<{ enqueued: number }> {
  if (!(await isFeatureFlagEnabled('reportIntegrityDetection'))) return { enqueued: 0 }
  const { entities, nextCursor } = await listPendingReportEntityPage(
    Date.now(),
    data.afterReportId,
    reportIds,
  )
  if (entities.length > 0) await enqueueReportIntegrityCheckBatch(entities)
  if (nextCursor) await enqueueContinueBackfillReportIntegrity(nextCursor, reportIds)
  return { enqueued: entities.length }
}
