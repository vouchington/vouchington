import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import { read, type QueryOptions } from '@data-stores/psql'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import type { BanEmbeddingHistoryCursor } from '@queues/background/enqueues/moderation-signals-jobs'
import sql from 'sql-template-strings'
import { getCommunitiesWorkLimit, MIN_BAN_EMBEDDING_HISTORY_ROW_BUDGET } from '../work-limits.mts'
import { isBanHistoryMatchCurrent } from './history-match.mts'
import { FIRST_UUID, readBanPostHistoryPage, startHistory } from './history-page.mts'
import type { BanEvasionSignalResult } from './types.mts'

const SOURCE_ROWS_PER_STEP = 2
const FINAL_MATCH_RECHECK_ROWS = 6

export function getBanHistoryScanBudget(): number {
  return (
    Math.max(
      MIN_BAN_EMBEDDING_HISTORY_ROW_BUDGET,
      getCommunitiesWorkLimit('ban_embedding_history_row_budget'),
    ) - FINAL_MATCH_RECHECK_ROWS
  )
}

type HistorySignals = {
  hasCandidate: boolean
  embedding: BanEvasionSignalResult
  contentHash: BanEvasionSignalResult
}

export async function scanBanPostHistory(
  communityId: string,
  candidateUserId: string,
  triggeringPostId?: string,
  previous?: BanEmbeddingHistoryCursor,
  options: QueryOptions = {},
): Promise<HistorySignals | { continuation: BanEmbeddingHistoryCursor }> {
  let cursor = previous ?? startHistory(new Date())
  // Leave room to revalidate both winning pairs within this run’s row budget.
  let remaining = getBanHistoryScanBudget()
  if (!cursor.hasCandidate) {
    const through = getMaxUuidv7ForDate(new Date(cursor.asOf))
    const { rows } = await read<{ has_candidate: boolean; count: number; after_id: string | null }>(
      sql`/* readBanHistoryCandidatePresence */
        WITH page AS MATERIALIZED (
          SELECT id, community_id, deleted_at
          FROM posts
          WHERE created_by_id = ${candidateUserId}
            AND id > ${cursor.afterPresenceId ?? FIRST_UUID}::uuid
            AND id >= ${triggeringPostId ?? FIRST_UUID}::uuid
            AND id <= ${triggeringPostId ?? through}::uuid
          ORDER BY id
          LIMIT ${remaining}
        )
        SELECT COALESCE(BOOL_OR(community_id = ${communityId} AND deleted_at IS NULL), FALSE) AS has_candidate,
               COUNT(*)::int AS count,
               (SELECT id FROM page ORDER BY id DESC LIMIT 1) AS after_id
        FROM page`,
      options,
    )
    const page = rows[0]!
    if (!page.has_candidate && page.count < remaining) return historySignals(cursor)
    cursor = {
      ...cursor,
      hasCandidate: page.has_candidate,
      afterPresenceId: page.after_id ?? undefined,
    }
    remaining -= page.count
  }
  // Each step reserves the ban and source rows and needs room for at least one candidate.
  const maxSteps = Math.floor((remaining - 1) / SOURCE_ROWS_PER_STEP)
  let historyCursor = cursor
  let exhausted = false
  for (let step = 0; step < maxSteps; step++) {
    const limit = remaining - SOURCE_ROWS_PER_STEP
    // oxlint-disable-next-line no-await-in-loop -- each bounded step needs the cursor from the preceding one.
    const page = await advanceBanHistory(
      communityId,
      candidateUserId,
      triggeringPostId,
      limit,
      historyCursor,
      options,
    )
    historyCursor = page.cursor
    if (page.rowsRead === 0) {
      exhausted = true
      break
    }
    remaining -= page.rowsRead
    if (remaining <= SOURCE_ROWS_PER_STEP) break
  }
  return exhausted
    ? finishHistory(communityId, candidateUserId, historyCursor, options)
    : { continuation: historyCursor }
}

async function advanceBanHistory(
  communityId: string,
  candidateUserId: string,
  triggeringPostId: string | undefined,
  limit: number,
  cursor: BanEmbeddingHistoryCursor,
  options: QueryOptions,
): Promise<{ cursor: BanEmbeddingHistoryCursor; rowsRead: number }> {
  const page = await readBanPostHistoryPage(
    communityId,
    candidateUserId,
    triggeringPostId,
    limit,
    cursor,
    options,
  )
  if (page.ban_id === null) return { cursor, rowsRead: 0 }
  const rowsRead = SOURCE_ROWS_PER_STEP + page.candidate_count
  const sameBan = cursor.banId === page.ban_id
  if (page.source_id === null) {
    return {
      cursor: {
        ...cursor,
        afterBanId: page.ban_id,
        banId: undefined,
        afterSourceId: undefined,
        sourceId: undefined,
        afterCandidateId: undefined,
      },
      rowsRead,
    }
  }

  const moreCandidates = page.candidate_count === limit
  const source = {
    banId: page.ban_id,
    sourceUserId: page.source_user_id!,
    sourcePostId: page.source_id,
  }
  const score = page.similarity
  return {
    cursor: {
      ...cursor,
      banId: page.ban_id,
      afterSourceId: moreCandidates ? (sameBan ? cursor.afterSourceId : undefined) : page.source_id,
      sourceId: moreCandidates ? page.source_id : undefined,
      afterCandidateId: moreCandidates ? (page.candidate_after ?? undefined) : undefined,
      best:
        page.embedding_candidate_id !== null &&
        score !== null &&
        (cursor.best === undefined || score > cursor.best.score)
          ? { ...source, score, candidatePostId: page.embedding_candidate_id }
          : cursor.best,
      hashMatch:
        cursor.hashMatch ??
        (page.hash_candidate_id === null
          ? undefined
          : { ...source, candidatePostId: page.hash_candidate_id }),
    },
    rowsRead,
  }
}

async function finishHistory(
  communityId: string,
  candidateUserId: string,
  cursor: BanEmbeddingHistoryCursor,
  options: QueryOptions,
): Promise<HistorySignals | { continuation: BanEmbeddingHistoryCursor }> {
  const cutoff = getEmbeddingThreshold('ban_evasion_similarity')
  const best = cursor.best && cursor.best.score >= cutoff ? cursor.best : undefined
  const [embeddingCurrent, hashCurrent] = await Promise.all([
    best === undefined || isBanHistoryMatchCurrent(communityId, candidateUserId, best, options),
    cursor.hashMatch === undefined ||
      isBanHistoryMatchCurrent(communityId, candidateUserId, cursor.hashMatch, options),
  ])
  // A post or ban changed during the scan. Find the next best current match from a fresh fence.
  return embeddingCurrent && hashCurrent
    ? historySignals(cursor, best)
    : { continuation: startHistory(new Date()) }
}

function historySignals(
  cursor: BanEmbeddingHistoryCursor,
  best?: BanEmbeddingHistoryCursor['best'],
): HistorySignals {
  return {
    hasCandidate: cursor.hasCandidate ?? false,
    embedding: best
      ? { matched: true, score: best.score, sourceUserId: best.sourceUserId }
      : { matched: false, score: 0 },
    contentHash: cursor.hashMatch
      ? { matched: true, score: 1, sourceUserId: cursor.hashMatch.sourceUserId }
      : { matched: false, score: 0 },
  }
}
