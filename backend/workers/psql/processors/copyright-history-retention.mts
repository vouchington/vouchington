import { enqueueCopyrightHistoryRetentionContinuation } from '@queues/psql/enqueues'
import type { CopyrightHistoryRetentionJobData } from '@queues/psql/types'
import { isCopyrightEvidenceRetentionDeletionEnabled } from '@services/copyright-notices/config'
import { retireCopyrightCaselessHistoryPage } from '@services/copyright-notices/retention-caseless-history'
import { dataRetentionConfig, getDataRetentionLimits } from '@services/data-retention/config'

/** One family owns each job's retry and cursor, independent of case admission and other sweeps. */
export async function processCopyrightHistoryRetention(
  data: Partial<CopyrightHistoryRetentionJobData> | undefined,
  limits?: ReturnType<typeof getDataRetentionLimits>,
) {
  await dataRetentionConfig.waitForInitialization()
  const resolvedLimits = limits ?? getDataRetentionLimits()
  const family = data?.family
  if (!family) throw new Error('Copyright history retention needs a family')
  if (!(await isCopyrightEvidenceRetentionDeletionEnabled())) return { scanned: 0, retired: 0 }

  const cutoff = data.cutoff ?? new Date().toISOString()
  const page = await retireCopyrightCaselessHistoryPage(
    { family, before: cutoff, ...(data.cursor ? { after: data.cursor } : {}) },
    resolvedLimits.batchSize,
  )
  if (page.next) {
    await enqueueCopyrightHistoryRetentionContinuation({
      family,
      cutoff,
      cursor: page.next,
    })
  }
  return page
}
