import { processRetainedSweep } from '@data-stores/valkey-glide-mq'
import type { PsqlJob } from '@queues/psql/types'
import { runDataRetentionCleanup } from '@services/data-retention'
import { dataRetentionConfig, getDataRetentionLimits } from '@services/data-retention/config'

type EvidenceRetentionJob = Extract<
  PsqlJob,
  {
    name: 'cleanupRejectedMembershipProviderEvidence' | 'cleanupVerifiedMembershipProviderEvidence'
  }
>

export async function processMembershipProviderEvidenceRetention(
  job: Pick<EvidenceRetentionJob, 'name' | 'data' | 'updateData' | 'moveToDelayed'>,
) {
  await dataRetentionConfig.waitForInitialization()
  const now = job.data.now ?? new Date().toISOString()
  const { after } = job.data
  const page = await runDataRetentionCleanup(getDataRetentionLimits(), {
    membershipProviderEvidence: {
      kind: job.name === 'cleanupRejectedMembershipProviderEvidence' ? 'rejected' : 'verified',
      now: new Date(now),
      after,
    },
  })
  return processRetainedSweep(
    job,
    async save => {
      if (page.next || page.deferred) await save({ now, after: page.next ?? after })
      return { ...page, hasMore: page.next !== null || page.deferred }
    },
    page.deferred ? { resumeAt: Date.now() + 60_000 } : {},
  )
}
