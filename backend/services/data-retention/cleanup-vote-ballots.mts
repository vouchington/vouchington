import { deleteSupersededVoteBallots } from './delete-superseded-vote-ballots.mts'
import { listOlderVoteBallotsForSuperseder } from './list-older-vote-ballots.mts'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { MINIMUM_TERMINAL_IDENTITY_RETENTION_DAYS } from '@services/ap-inbox-activities/config'
import { listVoteBallotSupersederCandidates } from './cleanup-vote-ballot-candidates.mts'
import { voteTables } from './vote-ballot-tables.mts'
import {
  checkpointVoteBallotCleanupCursor,
  lockVoteBallotCleanupCursor,
} from './cleanup-vote-ballot-cursor.mts'
import { cleanupDeferredPostVoteBallots } from './cleanup-deferred-post-votes.mts'
const BALLOT_RETENTION_DAYS = 90
const DAY_MS = 24 * 60 * 60 * 1_000
const REPLAY_RETENTION_MS = MINIMUM_TERMINAL_IDENTITY_RETENTION_DAYS * DAY_MS

export type VoteBallotCleanupPage = {
  voteTable: string
  scanned: number
  deleted: number
  hasMore: boolean
}
export async function cleanupSupersededVoteBallots(
  batchSize: number,
  now = new Date(),
  voteIdsByTable?: Readonly<Record<string, readonly string[]>>,
  tableNames?: readonly string[],
  options?: Parameters<typeof cleanupDeferredPostVoteBallots>[2],
): Promise<VoteBallotCleanupPage[]> {
  const selected = tableNames ? new Set(tableNames) : null
  if (selected && [...selected].some(table => !voteTables.some(config => config.table === table))) {
    throw new RangeError('Unknown ballot table in retention continuation')
  }
  const results: VoteBallotCleanupPage[] = []
  for (const { table } of voteTables) {
    if (selected && !selected.has(table)) continue
    const voteIds = voteIdsByTable ? (voteIdsByTable[table] ?? []) : undefined
    // oxlint-disable-next-line no-await-in-loop -- each ballot table owns an independent bounded cursor transaction.
    const page = await cleanupSupersededVoteBallotTable(table, batchSize, now, voteIds, options) // no-mistakes-disable-line query-reached-per-item: fixed schema-declared ballot tables each require one independent capped cursor transaction
    results.push(page)
  }
  return results
}

async function cleanupSupersededVoteBallotTable(
  voteTable: string,
  batchSize: number,
  now = new Date(),
  voteIds?: readonly string[],
  options?: Parameters<typeof cleanupDeferredPostVoteBallots>[2],
): Promise<VoteBallotCleanupPage> {
  const ordinary = await cleanupOrdinarySupersededVoteBallotTable(
    voteTable,
    batchSize,
    now,
    voteIds,
    options?.query,
  )
  if (voteTable !== 'post_votes' || voteIds) return ordinary
  const deferred = await cleanupDeferredPostVoteBallots(batchSize, now, options)
  return {
    ...ordinary,
    scanned: ordinary.scanned + deferred.scanned,
    deleted: ordinary.deleted + deferred.deleted,
    hasMore: ordinary.hasMore || deferred.hasMore,
  }
}

function validateBallotPage(batchSize: number, voteIds?: readonly string[]) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 5_000)
    throw new RangeError('Ballot cleanup batch size must be between 1 and 5000')
  if (voteIds && voteIds.length > batchSize)
    throw new RangeError('Scoped ballots must fit one page')
}

async function cleanupOrdinarySupersededVoteBallotTable(
  voteTable: string,
  batchSize: number,
  now = new Date(),
  voteIds?: readonly string[],
  borrowedQuery?: TransactionQuery,
): Promise<VoteBallotCleanupPage> {
  validateBallotPage(batchSize, voteIds)
  const config = voteTables.find(candidate => candidate.table === voteTable)
  if (!config) throw new RangeError(`Unknown ballot table: ${voteTable}`)
  // Election and relation schemas generate the ballot table and its matching entity column together.
  const { table, entityColumn } = config
  const cutoffId = getMinUuidv7ForDate(new Date(now.getTime() - BALLOT_RETENTION_DAYS * DAY_MS))
  const replayCutoffId = getMinUuidv7ForDate(new Date(now.getTime() - REPLAY_RETENTION_MS))
  await using ownedQuery = borrowedQuery ? undefined : await beginTransaction()
  const query = borrowedQuery ?? ownedQuery!
  const cursor = voteIds ? null : await lockVoteBallotCleanupCursor(query, table, cutoffId)
  const sweepCutoffId = cursor?.sweep_cutoff_id ?? cutoffId
  const candidateLimit = voteIds ? batchSize : Math.max(1, Math.floor(batchSize / 2))
  const olderLimit = voteIds ? batchSize : Math.max(1, batchSize - candidateLimit)
  const candidates = await listVoteBallotSupersederCandidates(
    query,
    table,
    entityColumn,
    sweepCutoffId,
    voteIds,
    cursor?.cursor_vote_id ?? null,
    candidateLimit + 1,
  )
  const candidatePage = candidates.slice(0, candidateLimit)
  const supersederIndex = candidatePage.findIndex(row => row.has_older)
  const superseder = candidatePage[supersederIndex]
  if (!superseder) {
    const hasMore = candidates.length > candidateLimit
    if (!voteIds && candidatePage.length > 0)
      await checkpointVoteBallotCleanupCursor(query, table, candidatePage.at(-1)!.id, hasMore)
    else if (!voteIds && !hasMore)
      await checkpointVoteBallotCleanupCursor(query, table, cursor?.cursor_vote_id ?? null, false)
    if (ownedQuery) await ownedQuery.commit()
    return { voteTable, scanned: candidatePage.length, deleted: 0, hasMore }
  }
  const olderArguments: (string | number)[] = [
    superseder.entity_id,
    superseder.user_id,
    superseder.id,
    sweepCutoffId,
    olderLimit + 1,
  ]
  if (voteTable === 'post_votes') olderArguments.push(replayCutoffId)
  const { rows: olderCandidates } = await listOlderVoteBallotsForSuperseder(
    query,
    table,
    olderArguments,
  )
  const page = olderCandidates.slice(0, olderLimit)
  if (voteTable === 'post_votes') {
    const protectedIds = page.flatMap(row => (row.protected_source ? [row.id] : []))
    if (protectedIds.length > 0)
      await query(
        `/* deferPendingActivityPubVoteSources */ UPDATE post_votes
         SET ballot_retention_deferred_at = $4::timestamptz
         WHERE post_id = $1::uuid AND user_id = $2::uuid AND id = ANY($3::uuid[])`,
        [superseder.entity_id, superseder.user_id, protectedIds, now],
      )
  }
  const { rows: deletedRows } = await deleteSupersededVoteBallots(query, table, [
    superseder.entity_id,
    superseder.user_id,
    page.flatMap(row => (row.protected_source ? [] : [row.id])),
    superseder.id,
  ])
  const olderHasMore = olderCandidates.length > olderLimit
  const hasMore = olderHasMore || candidates.length > supersederIndex + 1
  if (!voteIds)
    await checkpointVoteBallotCleanupCursor(
      query,
      table,
      olderHasMore
        ? (candidatePage[supersederIndex - 1]?.id ?? cursor?.cursor_vote_id ?? null)
        : superseder.id,
      hasMore,
    )
  if (ownedQuery) await ownedQuery.commit()
  return {
    voteTable,
    scanned: candidatePage.length + page.length,
    deleted: deletedRows[0]?.deleted ?? 0,
    hasMore,
  }
}
