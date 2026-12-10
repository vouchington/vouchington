import { createHash } from 'node:crypto'
import { enqueueDataRetentionCleanupContinuation } from '@queues/psql/enqueues'
import type { PsqlRetentionJobData } from '@queues/psql/types'
import { isCopyrightEvidenceRetentionDeletionEnabled } from '@services/copyright-notices/config'
import { retireCopyrightCaselessHistoryPage } from '@services/copyright-notices/retention-caseless-history'
import { getDataRetentionLimits } from '@services/data-retention/config'

/** One family owns each job's retry and cursor, independent of case admission and other sweeps. */
export async function processCopyrightHistoryRetention(
  data: PsqlRetentionJobData,
  jobId: string | undefined,
  limits = getDataRetentionLimits(),
) {
  const family = data.copyrightHistoryFamily
  const continuation = data.continuation
  const sweep =
    continuation?.copyrightHistory ?? (family && { family, before: new Date().toISOString() })
  if (!sweep) throw new Error('Copyright history retention needs a family')
  if (!(await isCopyrightEvidenceRetentionDeletionEnabled())) return { scanned: 0, retired: 0 }

  const page = await retireCopyrightCaselessHistoryPage(sweep, limits.batchSize)
  if (page.next) {
    if (!jobId) throw new Error('Copyright history continuation needs the current job ID')
    await enqueueDataRetentionCleanupContinuation({
      runId: continuation?.runId ?? createHash('sha256').update(jobId).digest('hex'),
      step: (continuation?.step ?? 0) + 1,
      activeClassifierSweeps: [],
      activeMembershipFamilies: [],
      activePostModerationKinds: [],
      copyrightHistory: { ...sweep, after: page.next },
    })
  }
  return page
}
