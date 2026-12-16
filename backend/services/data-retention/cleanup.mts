import {
  cleanupObsoleteAgentModerations,
  type AgentModerationCleanupContinuation,
  type AgentModerationCleanupResult,
  type AgentModerationRetentionOptions,
} from './cleanup-agent-moderations.mts'
import { applyRetentionLimits } from './cleanup-options.mts'
import { getTopicImportAttemptDeletionBatchSize, type DataRetentionLimits } from './config.mts'
import type { DataRetentionCleanupOptions } from './cleanup-run-options.mts'
import type { DataRetentionCleanupResult } from './cleanup-run-result.mts'
import { cleanupExpiredAccountFamilies } from './cleanup-expired-account-families.mts'
import {
  cleanupAuthFamilies,
  cleanupMembershipFamilies,
} from './cleanup-membership-auth-families.mts'
import { cleanupHistories } from './cleanup-histories.mts'
import { isMonthlyHistoryKind, MONTHLY_HISTORY_KINDS } from './cleanup-history-cutoffs.mts'
import { cleanupModerationEmbeddingFamilies } from './cleanup-moderation-embedding-families.mts'
import { cleanupClassifierVoteFamilies } from './cleanup-classifier-vote-families.mts'
import { cleanupTerminalRetentionFamilies } from './cleanup-terminal-retention-families.mts'
import { cleanupHackerNewsReferences } from './cleanup-hacker-news.mts'
import {
  cleanupMembershipProviderEvidence,
  type MembershipProviderEvidenceCleanupOptions,
  type MembershipProviderEvidenceCleanupPage,
} from './cleanup-membership-provider-evidence.mts'

export { cleanupObsoleteAgentModerations }
export type { AgentModerationRetentionOptions }

export function runAgentModerationRetentionCleanupPage(
  limits: DataRetentionLimits,
  continuation: AgentModerationCleanupContinuation,
  options: AgentModerationRetentionOptions = {},
): Promise<AgentModerationCleanupResult> {
  const overrides = { ...options, continuation }
  return cleanupObsoleteAgentModerations(applyRetentionLimits(limits, overrides))
}

export function runDataRetentionCleanup(
  limits: DataRetentionLimits,
  options: { membershipProviderEvidence: MembershipProviderEvidenceCleanupOptions },
): Promise<MembershipProviderEvidenceCleanupPage>
export function runDataRetentionCleanup(
  limits: DataRetentionLimits,
  options?: DataRetentionCleanupOptions,
): Promise<DataRetentionCleanupResult>
export async function runDataRetentionCleanup(
  limits: DataRetentionLimits,
  options:
    | DataRetentionCleanupOptions
    | { membershipProviderEvidence: MembershipProviderEvidenceCleanupOptions } = {},
): Promise<DataRetentionCleanupResult | MembershipProviderEvidenceCleanupPage> {
  if ('membershipProviderEvidence' in options)
    return cleanupMembershipProviderEvidence(limits.batchSize, options.membershipProviderEvidence)

  const historyFailures: Error[] = []
  let result: DataRetentionCleanupResult
  try {
    result = await runRetentionPhases(limits, options, historyFailures)
  } catch (err) {
    // A prerequisite failure stops the sequence without hiding earlier history failures.
    if (!historyFailures.length) throw err
    throw new AggregateError([...historyFailures, err], 'Daily retention failed', { cause: err })
  }
  if (historyFailures.length === 1) throw historyFailures[0]
  if (historyFailures.length) throw new AggregateError(historyFailures, 'Daily retention failed')
  return result
}

function resolveCadenceOptions(options: DataRetentionCleanupOptions): DataRetentionCleanupOptions {
  if (options.cadence !== 'monthly') return options
  return {
    ...options,
    families: (options.families ?? ['histories', 'paymentLedgers']).filter(
      family => family === 'histories' || family === 'paymentLedgers',
    ),
    histories: {
      ...options.histories,
      kinds: (options.histories?.kinds ?? MONTHLY_HISTORY_KINDS).filter(isMonthlyHistoryKind),
    },
    includeAgentModerations: false,
  }
}

async function runRetentionPhases(
  limits: DataRetentionLimits,
  rawOptions: DataRetentionCleanupOptions,
  historyFailures: Error[],
): Promise<DataRetentionCleanupResult> {
  const options = resolveCadenceOptions(rawOptions)
  // Topic-import attempts keep their own small batch (each row can retain a 4 MiB response), so the
  // shared batch size can only lower it.
  const topicImportLimits = {
    ...limits,
    batchSize: Math.min(limits.batchSize, getTopicImportAttemptDeletionBatchSize()),
  }
  const retainedPageSize = Math.min(limits.batchSize, 1_000)
  const hackerNewsActive =
    options.cadence !== 'monthly' &&
    (options.families === undefined || options.families.includes('hackerNewsReferences'))
  const hackerNewsReferences = hackerNewsActive
    ? await cleanupHackerNewsReferences()
    : { deleted: 0, hasMore: false }
  const bindingHistoryKind = 'membership_lineage_bindings'
  const bindingHistoryRequested =
    (options.families?.includes('histories') ?? true) &&
    (options.histories?.kinds !== undefined
      ? options.histories.kinds.includes(bindingHistoryKind)
      : options.cadence !== 'daily')
  // ast-grep-ignore: no-three-sequential-awaits -- binding history follows account purge, refund attribution, and payment ledger retirement.
  const { histories, ...account } = await cleanupExpiredAccountFamilies(
    limits,
    options,
    topicImportLimits,
    historyFailures,
  )
  const membership = await cleanupMembershipFamilies(limits, options)
  const bindingHistories = await cleanupHistories(
    {
      ...applyRetentionLimits(limits, options.histories),
      kinds:
        bindingHistoryRequested &&
        !(
          options.cadence === 'monthly' &&
          (membership.paymentLedgers.some(page => page.hasMore) ||
            histories.membership_refund_attributions.hasMore)
        )
          ? [bindingHistoryKind]
          : [],
    },
    historyFailures,
  )
  const auth = await cleanupAuthFamilies(limits, options)
  const moderation = await cleanupModerationEmbeddingFamilies(limits, options)
  const classifier = await cleanupClassifierVoteFamilies(limits, options)
  const terminal = await cleanupTerminalRetentionFamilies(limits, options, retainedPageSize)
  return {
    hackerNewsReferences,
    histories: { ...histories, [bindingHistoryKind]: bindingHistories[bindingHistoryKind] },
    ...terminal,
    ...account,
    ...membership,
    ...auth,
    ...moderation,
    ...classifier,
  }
}
