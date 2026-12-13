/* oxlint-disable react-doctor/async-parallel -- retention phases stay in dependent cleanup order. */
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
import { cleanupMembershipAuthFamilies } from './cleanup-membership-auth-families.mts'
import { cleanupHistories } from './cleanup-histories.mts'
import { cleanupModerationEmbeddingFamilies } from './cleanup-moderation-embedding-families.mts'
import { cleanupClassifierVoteFamilies } from './cleanup-classifier-vote-families.mts'
import { cleanupTerminalRetentionFamilies } from './cleanup-terminal-retention-families.mts'
import { cleanupHackerNewsReferences } from './cleanup-hacker-news.mts'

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

export async function runDataRetentionCleanup(
  limits: DataRetentionLimits,
  options: DataRetentionCleanupOptions = {},
): Promise<DataRetentionCleanupResult> {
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

async function runRetentionPhases(
  limits: DataRetentionLimits,
  options: DataRetentionCleanupOptions,
  historyFailures: Error[],
): Promise<DataRetentionCleanupResult> {
  // Topic-import attempts keep their own small batch (each row can retain a 4 MiB response), so the
  // shared batch size can only lower it.
  const topicImportLimits = {
    ...limits,
    batchSize: Math.min(limits.batchSize, getTopicImportAttemptDeletionBatchSize()),
  }
  const retainedPageSize = Math.min(limits.batchSize, 1_000)
  const hackerNewsActive =
    options.families === undefined || options.families.includes('hackerNewsReferences')
  const hackerNewsReferences = hackerNewsActive
    ? await cleanupHackerNewsReferences()
    : { deleted: 0, hasMore: false }
  const bindingHistoryKind = 'membership_lineage_bindings'
  const bindingHistoryActive =
    (options.families?.includes('histories') ?? true) &&
    (options.histories?.kinds?.includes(bindingHistoryKind) ?? true)
  // ast-grep-ignore: no-three-sequential-awaits -- binding history follows account purge and payment ledger retirement.
  const { histories, ...account } = await cleanupExpiredAccountFamilies(
    limits,
    options,
    topicImportLimits,
    historyFailures,
  )
  const membership = await cleanupMembershipAuthFamilies(limits, options)
  const bindingHistories = await cleanupHistories(
    {
      ...applyRetentionLimits(limits, options.histories),
      kinds: bindingHistoryActive ? [bindingHistoryKind] : [],
    },
    historyFailures,
  )
  const moderation = await cleanupModerationEmbeddingFamilies(limits, options)
  const classifier = await cleanupClassifierVoteFamilies(limits, options)
  const terminal = await cleanupTerminalRetentionFamilies(limits, options, retainedPageSize)
  return {
    hackerNewsReferences,
    histories: { ...histories, [bindingHistoryKind]: bindingHistories[bindingHistoryKind] },
    ...terminal,
    ...account,
    ...membership,
    ...moderation,
    ...classifier,
  }
}
