import { processFirstSplit, sweepFirstSplits } from './processors/first-split.mts'
import { COMMUNITY_SEARCH_COUNTS_VIEW, TRENDING_COMMUNITIES_VIEW } from '@queues/psql/config'
import { refreshCommunityDiscovery } from '@services/classifiers/refresh-community-discovery'
import {
  processMonthlyPartitionCleanup,
  type PartitionCleanupDependencies,
} from './processors/partition-cleanup.mts'
import {
  runMigrations,
  runViews,
  runConfigDriven,
  createMonthlyPartitions,
  createClassifierResultRange,
  retireClassifierResultRange,
  createUserDataRequestRange,
  retireUserDataRequestRange,
  refreshMaterializedView,
} from '@data-stores/psql/migrate'
import {
  runDataRetentionCleanup,
  type VoteRetentionCleanupOptions,
  type AgentModerationRetentionOptions,
  type DataRetentionCleanupOptions,
} from '@services/data-retention'
import { admitDataRetentionContinuations } from './processors/data-retention-continuation.mts'
import {
  enqueueVoteRetentionContinuationIfNeeded,
  processVoteRetentionContinuation,
} from './processors/vote-retention.mts'
import {
  processAgentModerationRetentionContinuation,
  startAgentModerationRetentionContinuation,
} from './processors/agent-moderation-retention.mts'
import { enqueueAIRetentionContinuations, enqueueReconcileVoteDrift } from '@queues/psql/enqueues'
import {
  dataRetentionConfig,
  getClassifierRetentionDays,
  getDataRetentionLimits,
} from '@services/data-retention/config'
import { reconcilePostVoteDrift } from '@services/elections-votes/shared'
import { releaseModerationTransparencyDays } from '@services/moderation-analytics/release-moderation-transparency-days'
import { cleanupExperienceSeries } from '@services/data-retention/cleanup-experience-series'
import { AI_RETENTION_FAMILIES, type PsqlJobs, type PsqlJobPayloads } from '@queues/psql/types'
import {
  processCopyrightRetentionContinuation,
  type CopyrightRetentionScope,
} from './processors/copyright-retention.mts'
import { processCopyrightHistoryRetention } from './processors/copyright-history-retention.mts'
import { processMonthlyDataRetention } from './processors/monthly-data-retention.mts'

type ProcessPsqlDependencies = PartitionCleanupDependencies & {
  runDataRetentionCleanup: (
    ...args: Parameters<typeof runDataRetentionCleanup>
  ) => ReturnType<typeof runDataRetentionCleanup>
  cleanupExperienceSeries: typeof cleanupExperienceSeries
  createPartitions: typeof createMonthlyPartitions
  refreshMaterializedView: typeof refreshMaterializedView
  runConfigDriven: typeof runConfigDriven
  runMigrations: typeof runMigrations
  runViews: typeof runViews
}

type ProcessPsqlOptions = {
  vote?: VoteRetentionCleanupOptions
  agentModeration?: AgentModerationRetentionOptions
  copyright?: CopyrightRetentionScope
  retention?: DataRetentionCleanupOptions
}

type ProcessPsqlArgs = {
  [TName in PsqlJobs]: [
    jobName: TName,
    data?: Partial<PsqlJobPayloads[TName]>,
    dependencies?: Partial<ProcessPsqlDependencies>,
    jobId?: string,
    options?: ProcessPsqlOptions,
  ]
}[PsqlJobs]

export default async function processPsql(
  ...[jobName, data, dependencies, jobId, options]: ProcessPsqlArgs
) {
  switch (jobName) {
    case 'runMigrations':
      return (dependencies?.runMigrations ?? runMigrations)()
    case 'runViews':
      return (dependencies?.runViews ?? runViews)()
    case 'runConfigDriven':
      return (dependencies?.runConfigDriven ?? runConfigDriven)()
    case 'createPartitions':
      if (data?.firstSplit) return processFirstSplit(data.firstSplit, data.firstSplitWake)
      if (data?.classifierRange) return createClassifierResultRange(data.classifierRange)
      if (data?.requestRange) return createUserDataRequestRange(data.requestRange)
      return (dependencies?.createPartitions ?? createMonthlyPartitions)()
    case 'cleanupPartitions': {
      if (data?.classifierRange) {
        await dataRetentionConfig.waitForInitialization()
        return retireClassifierResultRange(data.classifierRange, getClassifierRetentionDays())
      }
      if (data?.requestRange) return retireUserDataRequestRange(data.requestRange)
      if (!data?.partitionContinuation) await sweepFirstSplits()
      return processMonthlyPartitionCleanup(data, dependencies, jobId)
    }
    case 'dataRetentionCleanup': {
      await dataRetentionConfig.waitForInitialization()
      if (data?.cadence === 'monthly' || data?.continuation?.monthlyRetention)
        return processMonthlyDataRetention(data, jobId, options?.retention)
      const copyrightFamilies = data?.continuation?.copyrightFamilies
      if (copyrightFamilies) {
        return processCopyrightRetentionContinuation(data!.continuation!, options?.copyright)
      }
      const cadence = options?.retention?.cadence ?? 'daily'
      const result = data?.continuation
        ? await runDataRetentionCleanup(getDataRetentionLimits(), {
            ...options?.retention,
            cadence,
            activeCopyrightFamilies: [],
            classifierRecords: {
              ...options?.retention?.classifierRecords,
              activeSweeps:
                options?.retention?.classifierRecords?.activeSweeps === undefined
                  ? data.continuation.activeClassifierSweeps
                  : data.continuation.activeClassifierSweeps.filter(sweep =>
                      options.retention?.classifierRecords?.activeSweeps?.includes(sweep),
                    ),
            },
            activeMembershipFamilies: data.continuation.activeMembershipFamilies,
            postModerationLedger: {
              ...options?.retention?.postModerationLedger,
              kinds: data.continuation.activePostModerationKinds,
            },
            includeAgentModerations: false,
            ...(data.continuation.userPurge
              ? {
                  softDeletedUsers: {
                    ...options?.retention?.softDeletedUsers,
                    userPurge: data.continuation.userPurge,
                  },
                }
              : {}),
          })
        : await (dependencies?.runDataRetentionCleanup ?? runDataRetentionCleanup)(
            getDataRetentionLimits(),
            { ...options?.retention, cadence },
          )
      const aiFamilies = data?.continuation
        ? []
        : AI_RETENTION_FAMILIES.filter(
            family => !options?.retention?.families || options.retention.families.includes(family),
          )
      if (aiFamilies.length > 0) {
        await enqueueAIRetentionContinuations(aiFamilies)
      }
      await admitDataRetentionContinuations(result, data?.continuation, jobId)
      await startAgentModerationRetentionContinuation(result.agentModerations.continuation, jobId)
      // Only initial runs chain vote pages. The global series sweep also requires an unscoped run.
      if (!data?.continuation) {
        if (options?.retention?.families === undefined)
          await (dependencies?.cleanupExperienceSeries ?? cleanupExperienceSeries)(
            getDataRetentionLimits(),
          )
        await enqueueVoteRetentionContinuationIfNeeded(result, jobId)
      }
      return result
    }
    case 'continueAgentModerationRetentionCleanup':
      return processAgentModerationRetentionContinuation(data, options?.agentModeration)
    case 'continueVoteRetentionCleanup':
      return processVoteRetentionContinuation(data, jobId, options?.vote)
    case 'refreshMaterializedView': {
      if (!data?.viewName) {
        throw new Error('refreshMaterializedView job requires data.viewName')
      }
      if (data.viewName === COMMUNITY_SEARCH_COUNTS_VIEW)
        return refreshCommunityDiscovery('discovery')
      if (data.viewName === TRENDING_COMMUNITIES_VIEW) return refreshCommunityDiscovery('trending')
      return (dependencies?.refreshMaterializedView ?? refreshMaterializedView)(data.viewName)
    }
    case 'reconcileVoteDrift': {
      const result = await reconcilePostVoteDrift(undefined, { afterId: data?.afterId })
      if (result.afterId) await enqueueReconcileVoteDrift({ afterId: result.afterId })
      return result
    }
    case 'releaseModerationTransparencyDays':
      return releaseModerationTransparencyDays()
    case 'copyright.history-retention':
      return processCopyrightHistoryRetention(data, options?.copyright?.limits)
    case 'aiRetentionContinuation':
    case 'cleanupRejectedMembershipProviderEvidence':
    case 'cleanupVerifiedMembershipProviderEvidence':
    case 'cleanupDeletedConversations':
    case 'cleanupOperationalTombstones':
    case 'cleanupTerminalActivityIdentities':
    case 'copyright.case-purge':
    case 'moderationRetentionCleanup':
      break
  }
  throw new Error(`Unknown job: ${jobName}`)
}
