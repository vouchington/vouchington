/** Minimum-retention drop policies for every partitioned table. */

import {
  ALL_MONTHLY_PARTITION_TABLES,
  CLASSIFIER_RESULT_PARTITION_TABLES,
  COPYRIGHT_HISTORY_PARTITION_TABLES,
  POST_PARTITION_TABLES,
  USER_DATA_REQUEST_PARTITION_TABLES,
  USER_KEY_PARTITION_TABLES,
  USER_SESSION_PARTITION_TABLES,
} from './partition-config.mts'
import {
  PRE_DETACH_REFERENCE_CLEANUPS,
  type PreDetachReferenceCleanup,
} from './partition-pre-detach-cleanups.mts'

export type PartitionDropPolicy = {
  /** Null refuses every drop until the table owner specifies a minimum. */
  minimumRetentionDays: number | null
  /** Calendar-month minimum for monthly legal history; overrides approximate day windows. */
  minimumRetentionMonths?: number
  legalBasis?: string
  /** A partition-column FK to the held account's retained user identity. */
  legalHoldAccountColumn?: string
  /** History row is preserved by a legal hold on a copyright case party or review account. */
  copyrightHistory?: true
  /** Inbound FKs cleared before the detach, without a lock; the schema test requires coverage. */
  preDetachReferenceCleanups?: readonly PreDetachReferenceCleanup[]
  /** Each predicate must have a matching partial index on the partition parent. */
  inFlightPredicates?: readonly string[]
}

type PolicyEntry = [string, PartitionDropPolicy]

const NULL_MINIMUM_POLICIES: PolicyEntry[] = [
  ...POST_PARTITION_TABLES,
  ...USER_DATA_REQUEST_PARTITION_TABLES,
  ...CLASSIFIER_RESULT_PARTITION_TABLES,
  ...USER_SESSION_PARTITION_TABLES,
  ...USER_KEY_PARTITION_TABLES,
].map(table => [table, { minimumRetentionDays: null }])

const MONTHLY_POLICIES: PolicyEntry[] = ALL_MONTHLY_PARTITION_TABLES.map(config => [
  config.table,
  {
    minimumRetentionDays: config.retentionDays ?? null,
    legalBasis: 'docs/overview/architecture/partitioning-strategy.md',
    preDetachReferenceCleanups: PRE_DETACH_REFERENCE_CLEANUPS[config.table],
    ...(config.table === 'crawls' && {
      inFlightPredicates: ['completed_at IS NULL', 'has_pending_embeddings = TRUE'],
    }),
    ...(config.table === 'crawl_chunks' && {
      inFlightPredicates: ['gemini_embedding_2_embedding_created_at IS NULL'],
    }),
  },
])

const COPYRIGHT_HISTORY_POLICIES: PolicyEntry[] = COPYRIGHT_HISTORY_PARTITION_TABLES.map(config => [
  config.table,
  {
    minimumRetentionDays: config.retentionDays ?? null,
    minimumRetentionMonths: 72,
    legalBasis: 'docs/requirements/moderation/COPYRIGHT-NOTICES.md#evidence-retention',
    copyrightHistory: true,
  },
])

const CLASSIFIER_RESULT_POLICIES: PolicyEntry[] = CLASSIFIER_RESULT_PARTITION_TABLES.map(table => [
  table,
  {
    minimumRetentionDays: 90,
    legalBasis: 'docs/overview/architecture/partitioning-strategy.md',
  },
])

/**
 * A null minimum makes retirement fail closed until the table owner chooses a window. A later
 * entry replaces an earlier entry for the same table.
 */
export const PARTITION_DROP_POLICIES: Record<string, PartitionDropPolicy> = Object.fromEntries([
  ...NULL_MINIMUM_POLICIES,
  ...MONTHLY_POLICIES,
  ...COPYRIGHT_HISTORY_POLICIES,
  ...CLASSIFIER_RESULT_POLICIES,
  ...USER_DATA_REQUEST_PARTITION_TABLES.map((table): PolicyEntry => [
    table,
    {
      minimumRetentionDays: 30,
      legalBasis: 'docs/requirements/users/ACCOUNT-DELETION-DATA-REQUEST.md',
    },
  ]),
])
