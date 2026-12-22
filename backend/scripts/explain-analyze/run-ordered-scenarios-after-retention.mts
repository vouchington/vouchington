import { runApplicationQuestions } from './run-scenarios/community-application-question-write.mts'
import { runCopyrightAiRunRetentionCapacityScenario } from './run-scenarios/copyright-ai-run-retention-capacity.mts'
import { runCopyrightUnlinkedRecommendationRetentionScenario } from './run-scenarios/copyright-unlinked-recommendation-retention.mts'
import { runModerationAppealListCapacity } from './run-scenarios/moderation-appeal-list-capacity.mts'
import { runReviewDisputeHistory } from './run-scenarios/review-dispute-history.mts'
import { runApiKeyExpiryCapacityScenarios } from './run-scenarios/api-key-expiry-capacity.mts'
import { runModerationJudgementBackfillContinuationScenario } from './run-scenarios/moderation-judgement-backfill-continuation.mts'
import { runModerationJudgementMaintenanceScenarios } from './run-scenarios/moderation-judgement-maintenance.mts'
import { runModerationDigestPageScenarios } from './run-scenarios/moderation-digest-pages.mts'
import { runModerationTransparencyListCapacity } from './run-scenarios/moderation-transparency-list-capacity.mts'
import { runPostEmbeddingBanEvasionRecovery } from './run-scenarios/post-embedding-ban-evasion-recovery.mts'
import { runModerationDigestEvasionCapacity } from './run-scenarios/moderation-digest-evasion-capacity.mts'
import { runPostBanEvasionSuccessorCapacity } from './run-scenarios/post-ban-evasion-successor-capacity.mts'
import { runModerationReportPostSidecars } from './run-scenarios/moderation-report-post-sidecars.mts'
import { runCopyrightReceiptReviewRetirementCapacity } from './run-scenarios/copyright-receipt-review-retirement-capacity.mts'
import { runCopyrightRetainedEmailLookupScenarios } from './run-scenarios/copyright-retained-email-lookup.mts'
import { runCopyrightEmailFormDispatchCapacityScenarios } from './run-scenarios/copyright-email-form-dispatch.mts'
import { runTextEmbeddingRetentionCapacityScenario } from './run-scenarios/text-embedding-retention-capacity.mts'
import { runAiUsageRetentionCapacityScenario } from './run-scenarios/ai-usage-retention-capacity.mts'
import { runMcpAuditRetentionCapacityScenario } from './run-scenarios/mcp-audit-retention-capacity.mts'
import { runDeletedConversationRetentionCapacityScenarios } from './run-scenarios/deleted-conversation-retention-capacity.mts'
import { runCopyrightDecisionRecoveryAndHoldsScenarios } from './run-scenarios/copyright-decision-recovery-and-holds.mts'
import { runCopyrightCaselessHistoryRetentionCapacity } from './run-scenarios/copyright-caseless-history-retention-capacity.mts'

// History cleanup owns and commits its page transaction before the rollup assertions.
export const RETENTION_FIXTURES = [
  {
    name: 'ai-usage-retention',
    run: runAiUsageRetentionCapacityScenario,
    expected: ['ai-usage-retention-candidate-page', 'ai-usage-retention-monthly-fold'],
  },
  {
    name: 'mcp-audit-retention',
    run: runMcpAuditRetentionCapacityScenario,
    expected: ['mcp-audit-retention-held-actors'],
  },
] as const

export const AFTER_RETENTION_RUNNERS: readonly (() => Promise<unknown>)[] = [
  // The retained form corpus changes question statistics. Analyze it after ordinary plans.
  runApplicationQuestions,
  runModerationTransparencyListCapacity,
  runModerationDigestEvasionCapacity,
  runPostBanEvasionSuccessorCapacity,
  runModerationReportPostSidecars,
  runCopyrightAiRunRetentionCapacityScenario,
  runModerationJudgementMaintenanceScenarios,
  runModerationJudgementBackfillContinuationScenario,
  runModerationDigestPageScenarios,
  runPostEmbeddingBanEvasionRecovery,
  runModerationAppealListCapacity,
  runReviewDisputeHistory,
  runApiKeyExpiryCapacityScenarios,
  runCopyrightUnlinkedRecommendationRetentionScenario,
  runCopyrightReceiptReviewRetirementCapacity,
  runCopyrightRetainedEmailLookupScenarios,
  runCopyrightEmailFormDispatchCapacityScenarios,
  runTextEmbeddingRetentionCapacityScenario,
  runDeletedConversationRetentionCapacityScenarios,
  runCopyrightDecisionRecoveryAndHoldsScenarios,
  runCopyrightCaselessHistoryRetentionCapacity,
]
