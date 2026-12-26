import { backgroundQueueConfig, backgroundQueueMaxValues } from '@queues/background/config'
import { aiAgentsQueueConfig, aiAgentsQueueMaxValues } from '@queues/ai-agents/config'
import { BACKGROUND_ORDERING_CAPS } from '@queues/background/enqueues/ordering-caps'
import { BACKGROUNDCPU_ORDERING_CAPS } from '@queues/background-cpu/enqueues/ordering-caps'
import {
  replicaReadJobsConfig,
  replicaReadJobsMaxValues,
} from '@data-stores/valkey-glide-mq/replica-read-jobs'
import { orderingConfigFields } from '@data-stores/valkey-glide-mq/shared-queue-ordering'
import {
  backgroundCpuQueueConfig,
  backgroundCpuQueueMaxValues,
} from '@queues/background-cpu/config'
import {
  oauthAuthorizationExchangeWorkConfig,
  oauthAuthorizationExchangeWorkMaxValues,
} from '@services/oauth/work-limits'
import { defineBoundedWorkNamespace } from './registry-bounded-work-entry.mts'
import {
  oauthAccountFriendWorkConfig,
  oauthAccountFriendWorkMaxValues,
} from '@services/oauth-accounts/work-limits'
import { oauthGithubWorkConfig, oauthGithubWorkMaxValues } from '@services/oauth-github/work-limits'
import { oauthXWorkConfig, oauthXWorkMaxValues } from '@services/oauth-x/work-limits'
import { sesInboundWorkConfig, sesInboundWorkMaxValues } from '@queues/ses-inbound/config'
import {
  queueMonitoringWorkConfig,
  queueMonitoringWorkMaxValues,
} from '@services/queue-monitoring/work-limits'
import {
  psqlQueueConfig,
  psqlQueueDescriptions,
  psqlQueueMaxValues,
} from '@queues/psql/enqueues/ordering-config'

export const backgroundWorkEntries4 = [
  defineBoundedWorkNamespace({
    namespace: 'ai-agents-queue-config',
    config: aiAgentsQueueConfig,
    label: 'AI agents queue',
    maxValues: aiAgentsQueueMaxValues,
    descriptions: {
      background_response_recovery_concurrency:
        'Maximum concurrent inline background response recovery jobs across all workers.',
      jobs_per_minute:
        'Maximum AI agent jobs started per minute across all workers, for every provider the queue calls. The ceiling is the Gemini Decision 2 paid Tier 1 request limit.',
      tokens_per_minute:
        'Maximum model tokens per minute across all AI agent workers, for every provider the queue calls. The ceiling is the Gemini Decision 2 paid Tier 1 token limit.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'psql-queue-config',
    config: psqlQueueConfig,
    label: 'PostgreSQL queue',
    maxValues: psqlQueueMaxValues,
    descriptions: psqlQueueDescriptions,
  }),
  defineBoundedWorkNamespace({
    namespace: 'queue-monitoring-work-config',
    config: queueMonitoringWorkConfig,
    label: 'Queue monitoring',
    maxValues: queueMonitoringWorkMaxValues,
    descriptions: {
      retry_failed_limit: 'Failed jobs retried by one operator request across a queue domain.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'oauth-account-friend-work-config',
    config: oauthAccountFriendWorkConfig,
    label: 'OAuth account friend linkage',
    maxValues: oauthAccountFriendWorkMaxValues,
    descriptions: {
      friend_reference_connect_batch_size:
        'Existing incoming friend references resolved during one account connection.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'oauth-authorization-exchange-work-config',
    config: oauthAuthorizationExchangeWorkConfig,
    label: 'OAuth authorization exchange',
    maxValues: oauthAuthorizationExchangeWorkMaxValues,
    descriptions: {
      authorization_exchange_recovery_batch_size:
        'Authorization exchanges recovered per dispatcher run.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'background-cpu-queue-config',
    config: backgroundCpuQueueConfig,
    label: 'Background CPU queue',
    maxValues: backgroundCpuQueueMaxValues,
    descriptions: {
      ...orderingConfigFields(BACKGROUNDCPU_ORDERING_CAPS).descriptions,
      pause_recheck_ms: 'Milliseconds a paused CPU job waits before re-checking its domain.',
      pause_cache_ms: 'Milliseconds a CPU worker trusts a domain pause state.',
      domain_stats_scan_cap: 'Jobs scanned per state for one CPU domain-stats request.',
      single_backlog_scan_cap: 'Jobs scanned per state for Vertex single admission checks.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'background-queue-config',
    config: backgroundQueueConfig,
    label: 'Background queue',
    maxValues: backgroundQueueMaxValues,
    descriptions: {
      ...orderingConfigFields(BACKGROUND_ORDERING_CAPS).descriptions,
      pause_recheck_ms:
        'Milliseconds a job of a paused domain waits before it re-checks its domain.',
      pause_cache_ms:
        'Milliseconds a worker trusts a domain pause state before it reads PostgreSQL.',
      domain_stats_scan_cap:
        'Jobs scanned per domain and state for one operator domain-stats request.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'replica-read-jobs-work-config',
    config: replicaReadJobsConfig,
    label: 'Replica read jobs',
    maxValues: replicaReadJobsMaxValues,
    descriptions: {
      delay_ms:
        'Milliseconds a job waits before it reads, on the replica, the row whose write enqueued it, and the shortest wait between its retries while that row is missing. Raise it when replica lag exceeds it. Payments, sign-in and moderation read the primary and do not wait.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'ses-inbound-work-config',
    config: sesInboundWorkConfig,
    label: 'SES inbound email processing',
    maxValues: sesInboundWorkMaxValues,
    descriptions: {
      reconcile_max_pages_per_run: 'Maximum S3 copyright inbox pages per reconciliation job.',
      retained_failed_job_scan_limit: 'Failed SES process jobs scanned per reconciliation run.',
      max_mime_nodes: 'MIME nodes accepted in one inbound email message.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'oauth-github-work-config',
    config: oauthGithubWorkConfig,
    label: 'GitHub friend updates',
    maxValues: oauthGithubWorkMaxValues,
    descriptions: {
      friend_mutation_batch_size: 'Friend mutation batch size for oauth github processing.',
      max_provider_pages_per_run:
        'Provider friend pages one GitHub sync job reads before it continues in a follow-up job.',
      max_finalize_batches_per_run:
        'Stale friend delete batches one GitHub sync job runs before it continues in a follow-up job.',
    },
  }),
  defineBoundedWorkNamespace({
    namespace: 'oauth-x-work-config',
    config: oauthXWorkConfig,
    label: 'X friend updates',
    maxValues: oauthXWorkMaxValues,
    descriptions: {
      friend_mutation_batch_size: 'Friend mutation batch size for oauth x processing.',
      max_provider_pages_per_run:
        'Provider friend pages one X sync job reads before it continues in a follow-up job.',
      max_finalize_batches_per_run:
        'Stale friend delete batches one X sync job runs before it continues in a follow-up job.',
    },
  }),
]
