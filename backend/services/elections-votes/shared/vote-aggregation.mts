import { assertWhitelistedSqlIdentifier, read, write } from '@data-stores/psql'
import {
  VOTE_ENTITY_ID_COLUMN_IDENTIFIERS,
  VOTE_TABLE_IDENTIFIERS,
} from '@data-stores/psql/config-driven/utils/election-sql-identifiers'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { ReplicaBehindError } from '@modules/queue-errors/replica-row-missing'
import sql from 'sql-template-strings'
import type { AggregatedElectionStats, EntityElectionConfig } from './types.mts'

/**
 * Aggregates vote stats from replica for a specific entity.
 * Uses DISTINCT ON to resolve the current (latest) vote per user from the append-only table.
 *
 * Used by entity-specific services to calculate updated vote counts and scores from current votes.
 *
 * Intentionally reads the replica, not the primary: this recompute is a full idempotent
 * overwrite of an absolute value from an append-only vote table, run asynchronously with
 * throttle dedup and delayed through the throttle window plus the configured replica delay
 * (`backend/queues/vote-aggregation/enqueues/elections.mts`). No later recompute follows the last
 * vote of a burst, so a replica without one of the item's recent votes throws `ReplicaBehindError` and
 * the job retries.
 *
 * `votesBefore` bounds the votes that must be there. A later vote enqueues its own recount; requiring
 * it here would fail the recounts of an item with steady voting on a healthy replica.
 */
export async function aggregateElectionVoteStatsFromReplica(
  config: EntityElectionConfig,
  entityId: string,
  votesBefore = new Date(),
): Promise<AggregatedElectionStats> {
  const recentVoteIds = await getRecentVoteIdsFromPrimary(config, entityId, votesBefore)
  const { rows } = await read(buildAggregateElectionVoteStatsQuery(config, entityId, recentVoteIds))
  if (Number(rows[0]?.recent_votes_found) < recentVoteIds.length)
    throw new ReplicaBehindError(config.entityType, entityId)
  return getAggregatedElectionStats(rows)
}

export async function aggregateElectionVoteStatsFromPrimary(
  config: EntityElectionConfig,
  entityId: string,
): Promise<AggregatedElectionStats> {
  const { rows } = await write(buildAggregateElectionVoteStatsQuery(config, entityId))
  return getAggregatedElectionStats(rows)
}

/**
 * Votes can commit out of id order, so the newest id alone does not prove that the replica has the
 * ones below it. A vote would have to commit after this many newer ones on the same item to be missed.
 */
const RECENT_VOTE_LIMIT = 100

/**
 * Reads the primary, because it is what the replica is checked against. Every vote table's primary
 * key is the voted item, then the vote id, so this is one short index scan however many votes there are.
 */
async function getRecentVoteIdsFromPrimary(
  config: EntityElectionConfig,
  entityId: string,
  votesBefore: Date,
): Promise<string[]> {
  const query = sql`/* getRecentVoteIdsFromPrimary */
    SELECT election_vote.id
    FROM `
  query.append(
    assertWhitelistedSqlIdentifier(config.voteTable, VOTE_TABLE_IDENTIFIERS, 'voteTable'),
  )
  query.append(sql` AS election_vote
    WHERE election_vote.`)
  query.append(
    assertWhitelistedSqlIdentifier(
      config.entityIdColumn,
      VOTE_ENTITY_ID_COLUMN_IDENTIFIERS,
      'entityIdColumn',
    ),
  )
  query.append(sql` = ${entityId}
      AND election_vote.id < ${getMinUuidv7ForDate(votesBefore)}::uuid
    ORDER BY election_vote.id DESC
    LIMIT ${RECENT_VOTE_LIMIT}`)
  const { rows } = await write<{ id: string }>(query)
  return rows.map(row => row.id)
}

function buildAggregateElectionVoteStatsQuery(
  config: EntityElectionConfig,
  entityId: string,
  recentVoteIds: readonly string[] = [],
) {
  const query = sql`/* aggregateElectionVoteStats */
    WITH captured_snapshot AS MATERIALIZED (
      SELECT pg_current_snapshot() AS value
    ), snapshot_marker AS (
      SELECT
        pg_snapshot_xmax(value) AS xmax,
        (SELECT COUNT(*)::integer FROM pg_snapshot_xip(value)) AS xip_count
      FROM captured_snapshot
    ), current_votes AS (
      SELECT DISTINCT ON (election_vote.user_id) election_vote.user_id, election_vote.id, election_vote.score, `

  query.append(config.tracksNeutralScore ? sql`election_vote.score_is_neutral` : sql`FALSE`)
  query.append(sql` AS score_is_neutral
      FROM `)

  query.append(
    assertWhitelistedSqlIdentifier(config.voteTable, VOTE_TABLE_IDENTIFIERS, 'voteTable'),
  )
  query.append(sql` AS election_vote`)
  query.append(sql`
      WHERE `)
  query.append(
    assertWhitelistedSqlIdentifier(
      config.entityIdColumn,
      VOTE_ENTITY_ID_COLUMN_IDENTIFIERS,
      'entityIdColumn',
    ),
  )
  query.append(sql` = ${entityId}
  `)
  query.append(sql`      ORDER BY election_vote.user_id, election_vote.id DESC
    ), aggregated_stats AS (
    SELECT
      COALESCE(SUM(CASE WHEN cv.score > 0 THEN cv.score * u.vote_weight ELSE 0 END), 0)::double precision AS votes_score_up,
      COALESCE(SUM(CASE WHEN cv.score = 0 AND cv.score_is_neutral THEN u.vote_weight ELSE 0 END), 0)::double precision AS votes_score_none,
      COALESCE(-SUM(CASE WHEN cv.score < 0 THEN cv.score * u.vote_weight ELSE 0 END), 0)::double precision AS votes_score_down,
      COUNT(*) FILTER (WHERE cv.score > 0)::integer AS votes_count_up,
      COUNT(*) FILTER (WHERE cv.score = 0 AND cv.score_is_neutral)::integer AS votes_count_none,
      COUNT(*) FILTER (WHERE cv.score < 0)::integer AS votes_count_down
    FROM current_votes cv
    JOIN users u ON u.id = cv.user_id AND u.deleted_at IS NULL
    WHERE cv.score IS NOT NULL
    )
    SELECT
      aggregated_stats.*,
      (
        SELECT COUNT(*)::integer
        FROM `)
  query.append(
    assertWhitelistedSqlIdentifier(config.voteTable, VOTE_TABLE_IDENTIFIERS, 'voteTable'),
  )
  query.append(sql` AS recent_vote
        WHERE recent_vote.`)
  query.append(
    assertWhitelistedSqlIdentifier(
      config.entityIdColumn,
      VOTE_ENTITY_ID_COLUMN_IDENTIFIERS,
      'entityIdColumn',
    ),
  )
  query.append(sql` = ${entityId}
          AND recent_vote.id = ANY(${recentVoteIds}::uuid[])
      ) AS recent_votes_found,
      snapshot_marker.xmax AS votes_snapshot_xmax,
      snapshot_marker.xip_count AS votes_snapshot_xip_count
    FROM aggregated_stats
    CROSS JOIN snapshot_marker
  `)
  return query
}

type AggregatedElectionStatsRow = Omit<AggregatedElectionStats, 'snapshot'> & {
  votes_snapshot_xmax: string
  votes_snapshot_xip_count: number
}

function getAggregatedElectionStats(rows: Record<string, unknown>[]): AggregatedElectionStats {
  const row = rows[0] as AggregatedElectionStatsRow | undefined
  if (!row) throw new Error('Vote aggregation must return exactly one row')
  return {
    votes_score_up: row.votes_score_up,
    votes_score_none: row.votes_score_none,
    votes_score_down: row.votes_score_down,
    votes_count_up: row.votes_count_up,
    votes_count_none: row.votes_count_none,
    votes_count_down: row.votes_count_down,
    snapshot: {
      xmax: row.votes_snapshot_xmax,
      xipCount: row.votes_snapshot_xip_count,
    },
  }
}

/**
 * Updates entity vote stats if any values have changed.
 *
 * Uses IS DISTINCT FROM to handle null comparisons and only
 * updates rows when at least one value is different.
 * Skips if entityTable is null (entity_relation case — handled separately).
 */
export { updateElectionStatsIfChanged } from './vote-stats-update.mts'
