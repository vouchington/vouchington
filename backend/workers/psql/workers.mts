import { cleanupActivityPubTerminalIdentities } from '@services/data-retention/cleanup-activitypub-tombstones'
import { cleanupOperationalTombstones } from '@services/data-retention/cleanup-operational-tombstones'
import { createOperationalTombstoneRetentionHandlers } from './processors/operational-tombstone-retention.mts'
import { psql as psqlQueue } from '@queues/psql/queues'
import {
  admitsDailyRetentionResults,
  createPsqlRetentionDispatcher,
} from './processors/retention-dispatch.mts'
import type { runDataRetentionCleanup } from '@services/data-retention'
import {
  admitPendingTerminalActivityRetention,
  createTerminalActivityRetentionProcessor,
} from './processors/activitypub-terminal-retention.mts'
import {
  COPYRIGHT_CASE_PURGE_JOB_NAME,
  TERMINAL_ACTIVITY_RETENTION_JOB_NAME,
  QUEUE_NAME,
} from '@queues/psql/config'
import type { PsqlJob } from '@queues/psql/types'
import { createWorker } from '@data-stores/valkey-glide-mq'
import { getWorkerConcurrency } from '@vouchington/utils/worker-concurrency'
import processPsql from './processors.mts'
import { processModerationRetentionCleanup } from './processors/moderation-retention.mts'
import { createAIRetentionContinuationProcessor } from './processors/retention-continuation.mts'
import { processCopyrightCasePurge } from './processors/copyright-case-purge.mts'
import { processMembershipProviderEvidenceRetention } from './processors/membership-provider-evidence-retention.mts'

const processTerminalActivityRetention = createTerminalActivityRetentionProcessor(
  cleanupActivityPubTerminalIdentities,
)
const processAIRetentionContinuation = createAIRetentionContinuationProcessor()
const operationalTombstoneRetention = createOperationalTombstoneRetentionHandlers(
  psqlQueue,
  cleanupOperationalTombstones,
)

async function processPsqlJob(job: PsqlJob): Promise<unknown> {
  if (
    job.name === 'cleanupRejectedMembershipProviderEvidence' ||
    job.name === 'cleanupVerifiedMembershipProviderEvidence'
  )
    return processMembershipProviderEvidenceRetention(job)
  if (job.name === COPYRIGHT_CASE_PURGE_JOB_NAME) {
    return processCopyrightCasePurge(job)
  }
  if (job.name === TERMINAL_ACTIVITY_RETENTION_JOB_NAME) {
    return processTerminalActivityRetention(job)
  }
  if (job.name === 'moderationRetentionCleanup') {
    return processModerationRetentionCleanup(job)
  }
  if (job.name === 'aiRetentionContinuation') {
    return processAIRetentionContinuation(job)
  }

  // The named job union correlates these arguments; the tuple keeps that correlation at dispatch.
  const result = await processPsql(
    ...([job.name, job.data, undefined, job.id] as Parameters<typeof processPsql>),
  )
  if (admitsDailyRetentionResults(job)) {
    await admitPendingTerminalActivityRetention(
      (result as Awaited<ReturnType<typeof runDataRetentionCleanup>>).federationRetention,
    )
  }
  return result
}

export const psql = createWorker<unknown, unknown, PsqlJob>(
  QUEUE_NAME,
  createPsqlRetentionDispatcher({
    processRetained: operationalTombstoneRetention.processRetained,
    admitPending: operationalTombstoneRetention.admitPending,
    processDefault: processPsqlJob,
  }),
  {
    dedicatedCommandClient: true,
    concurrency: getWorkerConcurrency('psql', { baseline: 1, ignoreScale: true }),
  },
)
