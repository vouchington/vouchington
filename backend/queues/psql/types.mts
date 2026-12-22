import type { AnalyticsTableName } from '@data-stores/analytics/tables'
import type { NamedQueueJob } from '@data-stores/valkey-glide-mq'
import type {
  ModerationRecordCleanupKind,
  PostModerationRetentionKind,
} from '@voucha/types/entities/moderation-retention'

export type PsqlJobs = keyof PsqlJobPayloads

export const PSQL_MANUAL_ONLY_ADMIN_JOB_TYPES = [
  'runMigrations',
  'runViews',
  'runConfigDriven',
] as const satisfies readonly PsqlJobs[]

const PSQL_SCHEDULED_ADMIN_JOB_TYPES = [
  'createPartitions',
  'cleanupPartitions',
] as const satisfies readonly PsqlJobs[]

export const PSQL_ADMIN_JOB_TYPES = [
  ...PSQL_MANUAL_ONLY_ADMIN_JOB_TYPES,
  ...PSQL_SCHEDULED_ADMIN_JOB_TYPES,
] as const

export type PsqlAdminJobType = (typeof PSQL_ADMIN_JOB_TYPES)[number]

export type RefreshMaterializedViewData = {
  viewName: string
}

export type TerminalActivityRetentionData = {
  family: 'follow' | 'like' | 'followerDistributions'
}

export const OPERATIONAL_TOMBSTONE_FAMILIES = [
  'activitypub_post_likes',
  'remote_actors',
  'feed_hostname_blocks',
  'other_hostname_blocks',
  'deleted_conversations',
  'app_attestation_keys',
] as const
export type OperationalTombstoneFamily = (typeof OPERATIONAL_TOMBSTONE_FAMILIES)[number]
export type OperationalTombstoneRetentionData = { family: OperationalTombstoneFamily }

export type ModerationRetentionJobData = {
  rootJobId?: string
  hop?: number
  remainingKinds?: ModerationRecordCleanupKind[]
  receipt?: {
    deleted: number
    hasMore: boolean
    remainingKinds: ModerationRecordCleanupKind[]
  }
}

export const AI_RETENTION_FAMILIES = [
  'textEmbeddingCache',
  'terminalEmbeddingBatches',
  'oldMediaDeliveryChanges',
] as const

export type AIRetentionFamily = (typeof AI_RETENTION_FAMILIES)[number]
export type AIRetentionContinuationData = { family: AIRetentionFamily }

export const COPYRIGHT_RETENTION_FAMILIES = [
  'copyrightGuestCapabilities',
  'copyrightUnlinkedEmailIntakes',
  'copyrightReceiptReviews',
  'copyrightAiRuns',
] as const

export type CopyrightRetentionFamily = (typeof COPYRIGHT_RETENTION_FAMILIES)[number]

export type CopyrightCasePurgeJobData = { noticeId: string }

export type MembershipProviderEvidenceRetentionData = {
  now?: string
  after?: { at: string; id: string }
}

/** UTC calendar boundaries for one operator-managed, half-open UUIDv7 batch range. */
export type ClassifierPartitionRange = {
  fromDate: string
  toDate: string
  maxDefaultRows?: number
}

export type PsqlPartitionJobData = {
  firstSplitWake?: boolean
  firstSplit?: {
    family: 'classifier' | 'user-data-request'
    stage: 'start' | 'validate' | 'attach' | 'deadline' | 'timeout' | 'release'
    markerName?: string
    index?: number
  }
  classifierRange?: ClassifierPartitionRange
  requestRange?: ClassifierPartitionRange
  partitionContinuation?: {
    rootJobId: string
    step: number
    referenceDate: string
    after: { priority: number; partition: string }
  }
}

export const PAYMENT_LEDGER_RETENTION_FAMILIES = [
  'stripe_event',
  'membership_operation',
  'membership_reversal_case',
] as const

export type PaymentLedgerRetentionFamily = (typeof PAYMENT_LEDGER_RETENTION_FAMILIES)[number]

export type CopyrightHistoryFamily = 'repeatReviews' | 'deliveryReplay'
export type CopyrightHistoryCursor = { id: string; outcomeAt?: string }
export type CopyrightHistorySweep = {
  family: CopyrightHistoryFamily
  before: string
  after?: CopyrightHistoryCursor
}

export type MonthlyRetentionContinuation = {
  historyKinds: string[]
  paymentLedgerFamilies: PaymentLedgerRetentionFamily[]
}

export type CopyrightHistoryRetentionJobData = {
  family: CopyrightHistoryFamily
  cutoff?: string
  cursor?: CopyrightHistoryCursor
}

export type PsqlRetentionJobData = {
  cadence?: 'monthly'
  continuation?: {
    runId: string
    step: number
    activeClassifierSweeps: string[]
    activeMembershipFamilies: string[]
    /** A copyright continuation runs only these pending families, without another daily sweep. */
    copyrightFamilies?: CopyrightRetentionFamily[]
    monthlyRetention?: MonthlyRetentionContinuation
    activePostModerationKinds: PostModerationRetentionKind[]
    /** Bounded final-purge cursor; the continuation job is sensitive because it names a user. */
    userPurge?: { userId: string; communityId: string; afterModeratorId: string }
  }
}

export type AgentModerationRetentionContinuationData = {
  runId: string
  step: number
  agentModerationRetention: {
    afterDueAt: string
    afterId: string
    afterPostId: string
    upperBoundDueAt: string
    upperBoundId: string
  }
}

export type VoteRetentionContinuationData = {
  voteTables: string[]
  userAgentStrings: boolean
}

export type AthenaRetentionData = { runDate: string; table: AnalyticsTableName }

/** One source of truth for every PSQL job name and its producer payload. */
export type PsqlJobPayloads = {
  runMigrations: Record<string, never>
  runViews: Record<string, never>
  runConfigDriven: Record<string, never>
  createPartitions: PsqlPartitionJobData
  cleanupPartitions: PsqlPartitionJobData
  dataRetentionCleanup: PsqlRetentionJobData
  cleanupRejectedMembershipProviderEvidence: MembershipProviderEvidenceRetentionData
  cleanupVerifiedMembershipProviderEvidence: MembershipProviderEvidenceRetentionData
  cleanupTerminalActivityIdentities: TerminalActivityRetentionData
  moderationRetentionCleanup: ModerationRetentionJobData
  continueAthenaRetention: AthenaRetentionData
  aiRetentionContinuation: AIRetentionContinuationData
  continueVoteRetentionCleanup: VoteRetentionContinuationData
  /** Reserved name still rejected by the processor; no current producer. */
  cleanupDeletedConversations: Record<string, never>
  cleanupOperationalTombstones: OperationalTombstoneRetentionData
  continueAgentModerationRetentionCleanup: AgentModerationRetentionContinuationData
  refreshMaterializedView: RefreshMaterializedViewData
  reconcileVoteDrift: { afterId?: string }
  releaseModerationTransparencyDays: Record<string, never>
  'copyright.case-purge': CopyrightCasePurgeJobData
  'copyright.history-retention': CopyrightHistoryRetentionJobData
}

export type PsqlJob = NamedQueueJob<PsqlJobPayloads>
