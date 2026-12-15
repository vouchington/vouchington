import type { PageResult } from './classifier-sweep-types.mts'
import { runClassifierSweep } from './run-classifier-sweep.mts'
import type { OwnedTransaction } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import sql from 'sql-template-strings'
import { getRetentionCutoffDate } from './cleanup-options.mts'
import { cleanupClassifierDecisionRecords } from './cleanup-classifier-decision-records.mts'
import { deleteOldClassifierRuns } from './cleanup-classifier-runs.mts'
import { deleteDeletedSubjectClassifierRequests } from './cleanup-classifier-requests.mts'

type ClassifierCleanupOptions = {
  retentionDays: number
  batchSize: number
  maxBatches: number
  now?: Date
  lowerBoundDate?: Date
  runIds?: readonly string[]
  requestIds?: readonly string[]
  topicResultBatchIds?: readonly string[]
  activeSweeps?: readonly string[]
}

export type ClassifierCleanupResult = {
  runCandidates: PageResult
  agentTopics: PageResult
  localOutcomes: PageResult
  runs: PageResult
  topicResults: PageResult
  storyResults: PageResult
  communityPromptResults: PageResult
  decisionCandidates: PageResult
  calls: PageResult
  batches: PageResult
  requests: PageResult
  deletedSubjectIdentities: PageResult
  versionedIdentities: PageResult
  identities: PageResult
}

/**
 * Expire terminal run payloads after bounded child sweeps. Promptless identities retire with their
 * removed run in the same transaction. Versioned cache identities retire when a newer prompt version is
 * currently active, a newer identity exists for the same subject, the real subject is deleted, or
 * their payload was superseded before completing; pending run payloads keep their identity.
 * Attached result ranges retire by operator action; expired DEFAULT rows retire in bounded pages
 * before their candidate snapshots, calls, and batches. Deleted-subject requests retire before
 * their retained identity roots.
 */
export async function cleanupClassifierRecords(
  options: ClassifierCleanupOptions,
): Promise<ClassifierCleanupResult> {
  const cutoffId = getMinUuidv7ForDate(getRetentionCutoffDate(options.retentionDays, options.now))
  const lowerBoundId = getMinUuidv7ForDate(options.lowerBoundDate ?? new Date(0))
  const { batchSize, maxBatches } = options
  const limits = { cutoffId, lowerBoundId, batchSize, maxBatches }
  const active = (sweep: keyof ClassifierCleanupResult) =>
    options.activeSweeps === undefined || options.activeSweeps.includes(sweep)
  const skip = { scanned: 0, deleted: 0, hasMore: false }
  const [runCandidates, agentTopics, localOutcomes] = await Promise.all([
    active('runCandidates')
      ? runClassifierSweep(limits, { kind: 'children', sweep: 'run_candidates' })
      : skip,
    active('agentTopics')
      ? runClassifierSweep(limits, { kind: 'children', sweep: 'agent_topics' })
      : skip,
    active('localOutcomes')
      ? runClassifierSweep(limits, { kind: 'children', sweep: 'local_outcomes' })
      : skip,
  ])
  const runs = active('runs')
    ? await runClassifierSweep(limits, {
        kind: 'records',
        sweep: 'runs',
        deletePage: deleteOldClassifierRuns,
        recordIds: options.runIds,
      })
    : skip
  const decisions = await cleanupClassifierDecisionRecords(
    cutoffId,
    lowerBoundId,
    batchSize,
    maxBatches,
    options.activeSweeps,
    options.topicResultBatchIds,
  )
  const requests = active('requests')
    ? await runClassifierSweep(
        { ...limits, cutoffId: getMinUuidv7ForDate(options.now ?? new Date()) },
        {
          kind: 'records',
          sweep: 'requests',
          deletePage: deleteDeletedSubjectClassifierRequests,
          recordIds: options.requestIds,
        },
      )
    : skip
  const deletedSubjects = active('deletedSubjectIdentities')
    ? await runClassifierSweep(
        { ...limits, cutoffId: getMinUuidv7ForDate(options.now ?? new Date()) },
        {
          kind: 'records',
          sweep: 'identities',
          deletePage: deleteDeletedSubjectClassifierIdentities,
        },
      )
    : skip
  const oldVersions = active('versionedIdentities')
    ? await runClassifierSweep(
        { ...limits, cutoffId: getMinUuidv7ForDate(options.now ?? new Date()) },
        { kind: 'versions' },
      )
    : skip
  const identities = {
    scanned: deletedSubjects.scanned + oldVersions.scanned,
    deleted: deletedSubjects.deleted + oldVersions.deleted,
    hasMore: deletedSubjects.hasMore || oldVersions.hasMore,
  }
  return {
    runCandidates,
    agentTopics,
    localOutcomes,
    runs,
    ...decisions,
    requests,
    deletedSubjectIdentities: deletedSubjects,
    versionedIdentities: oldVersions,
    identities,
  }
}

async function deleteDeletedSubjectClassifierIdentities(
  query: OwnedTransaction,
  ids: readonly string[],
): Promise<number> {
  const { rowCount } = await query(sql`/* deleteDeletedSubjectClassifierIdentities */
    DELETE FROM classifier_run_identities identity
    WHERE identity.id = ANY(${[...ids]}::uuid[])
      AND NOT EXISTS (SELECT 1 FROM classifier_runs run WHERE run.id = identity.id)
      AND (
        (identity.post_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM posts post WHERE post.id = identity.post_id
        ))
        OR (identity.rss_feed_item_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM rss_feed_items item WHERE item.id = identity.rss_feed_item_id
        ))
      )`)
  return rowCount ?? 0
}
