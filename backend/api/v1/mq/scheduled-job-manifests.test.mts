import { afterEach, describe, expect, it, vi } from 'vitest'
import { validateScheduledJobManifests } from '../../../modules/scheduled-job-manifest/validation.mts'
import { allLiveWorkerQueueNames } from '@modules/worker-queue-inventory'
import type { BloomFilterRebuildInput } from '@queues/bloom-filters/types'
import { enqueueGlideMqStats } from '@queues/heartbeat/enqueues'
import {
  PRIORITY_DEFAULT,
  REFRESH_MATERIALIZED_VIEW_JOB_NAME,
  RSS_FEED_CRAWL_TIERS_VIEW,
} from '@queues/psql/config'
import { psql } from '@queues/psql/queues'
import { BACKFILL_REGISTRY } from '@services/queue-monitoring/backfills-registry'
import { SCHEDULED_JOB_MANIFESTS } from '@services/queue-monitoring/scheduled-job-manifests'
import { SCHEDULED_JOBS_REGISTRY } from '@services/queue-monitoring/scheduled-jobs-registry'

const PSQL_SCHEDULED_ADMIN_JOB_TYPES = ['createPartitions', 'cleanupPartitions'] as const

/** Every production rebuild input, so a new BloomFilterRebuildInput fails this file at typecheck. */
function bloomFilterRebuildInputs(): BloomFilterRebuildInput[] {
  const inputs = {
    'url-blocklist': true,
    'email-blocklist': true,
    embedding: true,
    'entity-cache': true,
    'api-keys': true,
  } as const satisfies Record<BloomFilterRebuildInput, true>
  return Object.keys(inputs) as BloomFilterRebuildInput[]
}
const EXPECTED_SCHEDULED_JOBS = [
  'background-cpu/gemini-embeddings:backlog-dispatcher',
  'background-cpu/gemini-embeddings:creation-dispatcher',
  'background-cpu/gemini-embeddings:poll-dispatcher',
  'background-cpu/gemini-embeddings:post_trigger_recovery',
  'background-cpu/gemini-embeddings:reconcile_existing_posts',
  'background-cpu/gemini-embeddings:reconcile_existing_rss_feed_items',
  'background-cpu/gemini-embeddings:reconcile_existing_topics',
  'background-cpu/gemini-embeddings:stale-cleanup-dispatcher',
  'background-cpu/content-analysis:cleanup-abandoned-uploads-schedule',
  'background-cpu/crawl:boilerplate-removal-dispatcher',
  'background-cpu/crawl:crawl_cleanup',
  'background-cpu/crawl:crawl_hostnames_dispatcher',
  'background-cpu/crawl:crawl_tier1_dispatcher',
  'background-cpu/crawl:crawl_tier2_dispatcher',
  'background-cpu/crawl:referral-links-dispatcher',
  'background-cpu/crawl:refresh_hostname_crawler_dispatcher',
  'background-cpu/crawl:unfurl-referral-links-dispatcher',
  'background/account-data-requests-cleanup',
  'background/accountDataRequestRecovery',
  'ai_agents/expireStuckReportJudgementRuns',
  'ai_agents/expireStuckCopyrightEmailRuns',
  'ai_agents/expireStuckCopyrightAppealRuns',
  'ai_agents/expireStuckCopyrightGuidanceRuns',
  'ai_agents/expireStuckAppealResolutionRuns',
  'ai_agents/expireStuckDisputeResolutionRuns',
  'ai_agents/reconcileAutoDispatchJudgements',
  'ai_agents/reconcileCopyrightEmailDispatches',
  'ai_agents/reconcileCopyrightFormScreeningDispatches',
  'ai_agents/reconcileCopyrightFormEffectDispatches',
  'ai_agents/reconcileCopyrightAppealDispatches',
  'ai_agents/reconcileCopyrightSubmissionGuidanceDispatches',
  'ai_agents/reconcileClassifierRuns',
  'background/email-digests-api-key-expiry',
  'background/email-digests-moderation-summary',
  'background/email-digests-engagement',
  'background/entityListenerReconciliation',
  'background/evals-expire-cases',
  'background/evals-reconcile',
  'background/evals-repair-sources',
  'background/evals-retire-runs',
  'background/community-ban-reconciliation',
  'background/hostnameBlockingRecovery',
  'background/dispatchFacebookFriends',
  'background/dispatchXFriends',
  'background/dispatchGithubFriends',
  'heartbeat/publish-glidemq-stats',
  'background/activitypub-posts-recovery',
  'background/activitypub-departures-recovery',
  'background/imports-recover-stalled',
  'memberships/dispatchMembershipPauseCollection',
  'memberships/dispatchMembershipRefundReconciliation',
  'memberships/membershipEntitlementEffects',
  'memberships/membershipGrantExpiry',
  'memberships/appleNotificationRecovery',
  'memberships/googlePlayNotificationRecovery',
  'memberships/googlePlayAcknowledgementRecovery',
  'memberships/googlePlayActiveSourceRecovery',
  'memberships/googlePlayOidcTrustRefresh',
  'memberships/microsoftStoreSourceRecovery',
  'memberships/membershipVerificationRecovery',
  'memberships/recoverStripePurchaseCollisions',
  'memberships/renewalNotificationCheck',
  'memberships/stripeCatalogReconciliation',
  'memberships/stripeEventRecovery',
  'background/hostnameCacheInvalidationSweep',
  'background/community-activity-digest-weekly',
  'background/media-delivery-registry-reconciliation',
  'background/copyright-action-reconciliation-forms',
  'background/copyright-action-reconciliation-decisions',
  'background/copyright-action-reconciliation-enforcement',
  'background/copyright-action-reconciliation-suspended',
  'background/copyright-action-reconciliation-blocked',
  'background/copyright-action-reconciliation-restorations',
  'background/copyright-action-reconciliation-actions',
  'background/copyright-action-reconciliation-purges',
  'background/copyright-action-reconciliation-staydown',
  'background/copyright-delivery-reconciliation',
  'background/copyright-dsa-statement-reconciliation',
  'background/copyright-case-purge-admission',
  'background/copyright-review-target-page',
  'background/notification-push-intent-recovery',
  'background/post-proof-expiry',
  'background/reconcile-image-quarantines',
  'background/reconcile-post-moderation',
  'background/oauthAuthorizationExchangeDispatcher',
  'psql/cleanup-partitions-daily',
  'psql/create-partitions-monthly',
  'psql/copyright-repeat-review-retention',
  'psql/copyright-delivery-replay-retention',
  'psql/data-retention-cleanup-daily',
  'psql/data-retention-cleanup-monthly',
  'psql/cleanupRejectedMembershipProviderEvidence',
  'psql/cleanupVerifiedMembershipProviderEvidence',
  'psql/moderation-retention-cleanup-daily',
  'psql/moderation-transparency-release-daily',
  'psql/reconcile-vote-drift',
  'psql/refresh-community-search-counts',
  'psql/refresh-platform-stats',
  'psql/refresh-referral-program-link-counts',
  'psql/refresh-rss-feed-crawl-tiers',
  'psql/refresh-top-hashtags',
  'psql/refresh-trending-rss-feeds',
  'psql/refresh-trending-communities',
  'psql/refresh-trending-topics',
  'background/dispatchRssFeeds',
  'background/dispatchRssFeedWebsubRequests',
  'rss-feed-maintenance/reconcileRssFeedItemCategorySnapshots',
  'rss-feed-maintenance/reconcileTopicAliasCategoryMappings',
  'rss-feed-maintenance/recoverRssFeedHardDeletes',
  'rss-feed-maintenance/recoverTopicAliasUnlinks',
  'background/ses-inbound-reconciliation',
  'background/sitemaps-backfill-processMonthlyBackfillArchiveDispatcher',
  'background/sitemaps-backfill-processNightlyBackfillWeekDispatcher',
  'background/sitemaps-backfill-processWeeklyBackfillMonthDispatcher',
  'background/reconcileStoryPostRelatedUrlProjections',
  'background/blacklistDispatcher',
  'background/userDeletionRecovery',
  'background/deletedUserBallotSweep',
  'background/topic-merge-recover-stalled',
  'background/voteWeightAgeMilestones',
  'background/voteWeightMembershipExpirations',
  'background/voteWeightFamilySourceChanges',
  'background/voteWeightDirtyMarkers',
  'background/repairHackerNewsFlags',
  'background/readmitHackerNewsLookups',
].toSorted()

describe('scheduled job manifest catalog', () => {
  afterEach(() => vi.restoreAllMocks())

  it('imports the registered manifests and exact scheduled jobs', () => {
    expect(SCHEDULED_JOB_MANIFESTS).toHaveLength(13)
    expect(
      SCHEDULED_JOB_MANIFESTS.flatMap(manifest =>
        manifest.jobs.map(job => `${manifest.queueName}/${job.schedulerId}`),
      ).toSorted(),
    ).toEqual(EXPECTED_SCHEDULED_JOBS)
  })

  it('validates every manifest and operator surface', () => {
    expect(() => validateScheduledJobManifests(SCHEDULED_JOB_MANIFESTS)).not.toThrow()
    for (const manifest of SCHEDULED_JOB_MANIFESTS) {
      for (const job of manifest.jobs) expect(job.operatorSurfaces.length).toBeGreaterThan(0)
    }
  })

  it('uses only live queues', () => {
    const queues = new Set(allLiveWorkerQueueNames())
    expect(SCHEDULED_JOB_MANIFESTS.every(manifest => queues.has(manifest.queueName))).toBe(true)
  })

  it('references only live operator inputs', () => {
    const backfills = new Set(BACKFILL_REGISTRY.map(backfill => backfill.id))
    const scheduledPsqlTypes = new Set<string>(PSQL_SCHEDULED_ADMIN_JOB_TYPES)
    const blooms = new Set<string>(bloomFilterRebuildInputs())
    const valid = SCHEDULED_JOB_MANIFESTS.flatMap(manifest =>
      manifest.jobs.flatMap(job => job.operatorSurfaces),
    ).map(surface => {
      if (surface.kind === 'backfill') return backfills.has(surface.backfillId)
      if (surface.kind === 'psql') return scheduledPsqlTypes.has(surface.jobType)
      if (surface.kind === 'valkey-bloom-filter') return blooms.has(surface.rebuildInput)
      return true
    })
    expect(valid).not.toContain(false)
    expect(
      SCHEDULED_JOB_MANIFESTS.flatMap(manifest => manifest.jobs)
        .flatMap(job => job.operatorSurfaces)
        .flatMap(surface => (surface.kind === 'psql' ? [surface.jobType] : []))
        .toSorted(),
    ).toEqual([...PSQL_SCHEDULED_ADMIN_JOB_TYPES].toSorted())
  })

  it('projects every scheduled API surface', () => {
    expect(new Set(SCHEDULED_JOBS_REGISTRY.map(job => job.id)).size).toBe(
      SCHEDULED_JOBS_REGISTRY.length,
    )
    for (const job of SCHEDULED_JOBS_REGISTRY) expect(typeof job.trigger).toBe('function')
    expect(SCHEDULED_JOBS_REGISTRY).toContainEqual({
      id: 'publish-glidemq-stats',
      queue_name: 'heartbeat',
      job_name: 'publish-glidemq-stats',
      schedule: 'every 5m',
      description: 'Publish class-aggregated GlideMQ depth and staleness to CloudWatch',
      trigger: enqueueGlideMqStats,
    })
    expect(SCHEDULED_JOBS_REGISTRY).toContainEqual(
      expect.objectContaining({
        id: 'reconcileClassifierRuns',
        queue_name: 'ai_agents',
        job_name: 'reconcile-classifier-runs',
        schedule: '*/5 * * * *',
        trigger: expect.any(Function),
      }),
    )
    expect(SCHEDULED_JOBS_REGISTRY).toContainEqual(
      expect.objectContaining({
        id: 'stripeCatalogReconciliation',
        queue_name: 'memberships',
        job_name: 'reconcileStripeMembershipCatalog',
        schedule: 'every 5m',
      }),
    )
    expect(
      SCHEDULED_JOBS_REGISTRY.map(({ trigger, ...job }) => ({
        ...job,
        triggerName: trigger.name || '[anonymous]',
      })),
    ).toMatchSnapshot()
  })

  it('uses human-readable descriptions without raw mv_ view identifiers', () => {
    const rawDescriptions = [
      ...SCHEDULED_JOBS_REGISTRY.map(job => job.description),
      ...SCHEDULED_JOB_MANIFESTS.flatMap(m => m.jobs)
        .flatMap(job => job.operatorSurfaces)
        .flatMap(surface => (surface.kind === 'scheduled-jobs' ? [surface.description] : [])),
    ].filter(description => /\bmv_[a-z0-9_]+\b/i.test(description))
    expect(rawDescriptions).toEqual([])
  })

  it('keeps the crawl-tier materialized-view trigger behavior', async () => {
    const entry = SCHEDULED_JOBS_REGISTRY.find(job => job.id === 'refreshRssFeedCrawlTiers')
    if (!entry) throw new Error('refreshRssFeedCrawlTiers scheduled job not found')
    const add = vi.spyOn(psql, 'add').mockResolvedValue(undefined as never)
    await entry.trigger()
    expect(add).toHaveBeenCalledExactlyOnceWith(
      REFRESH_MATERIALIZED_VIEW_JOB_NAME,
      { viewName: RSS_FEED_CRAWL_TIERS_VIEW },
      expect.objectContaining({ priority: PRIORITY_DEFAULT }),
    )
  })

  it('pins every runtime scheduler contract', () => {
    expect(
      SCHEDULED_JOB_MANIFESTS.flatMap(manifest =>
        manifest.jobs.map(job => ({
          queueName: manifest.queueName,
          schedulerId: job.schedulerId,
          repeat: typeof job.repeat === 'function' ? '[runtime repeat]' : job.repeat,
          template: {
            name: job.template.name,
            ...resolveTemplateData(job.template),
            opts: resolve(job.template.opts),
          },
          environment: job.environment ?? 'all',
          registration: job.registration ?? 'parallel',
          operatorSurfaces: job.operatorSurfaces.map(surface =>
            surface.kind === 'scheduled-jobs' ? { ...surface, trigger: '[function]' } : surface,
          ),
        })),
      ),
    ).toMatchSnapshot()
  })
})

function resolve<T>(value: T | (() => T) | undefined): T | undefined {
  return typeof value === 'function' ? (value as () => T)() : value
}

function resolveTemplateData(
  template: (typeof SCHEDULED_JOB_MANIFESTS)[number]['jobs'][number]['template'],
): { data?: unknown } {
  const data = template.dataFactory === undefined ? template.data : template.dataFactory()
  return data === undefined ? {} : { data: normalizeData(data) }
}
function normalizeData(data: unknown): unknown {
  if (typeof data !== 'object' || data === null) return data
  if ('scheduled_at' in data && typeof data.scheduled_at === 'string')
    return { ...data, scheduled_at: '[runtime ISO timestamp]' }
  return data
}
