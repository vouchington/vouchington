import type { TransactionQuery } from '@data-stores/psql'
import type {
  VoteBallotEntityColumn,
  VoteBallotTable,
} from '@data-stores/psql/config-driven/utils/election-schema-config'

// Keep the sweep in schema order. The registry test checks each table and its matching column.
const TABLES = [
  { table: 'post_votes', entityColumn: 'post_id' },
  { table: 'topic_votes', entityColumn: 'topic_id' },
  { table: 'hostname_votes', entityColumn: 'hostname_id' },
  { table: 'rss_feed_item_votes', entityColumn: 'rss_feed_item_id' },
  { table: 'agent_moderation_votes', entityColumn: 'agent_moderation_id' },
  { table: 'user_vouch_votes', entityColumn: 'target_user_id' },
  { table: 'relation__user__category__topic__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__post__category__topic__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__post__category__topic_alias__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__post__related__post__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__post__related__url__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__related__topic__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__category__topic__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__publisher_type__topic__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__faq__post__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__related__post__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__related__url__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__faq__url__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__guide__url__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__landing_page__url__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__topic__terms_of_service__url__votes', entityColumn: 'entity_relation_id' },
  { table: 'relation__rss_feed_item__category__topic__votes', entityColumn: 'entity_relation_id' },
  {
    table: 'relation__rss_feed_item__category__topic_alias__votes',
    entityColumn: 'entity_relation_id',
  },
] as const satisfies readonly { table: VoteBallotTable; entityColumn: VoteBallotEntityColumn }[]
export const voteTables = [
  ...TABLES.map(entry => ({ table: entry.table, entityColumn: entry.entityColumn })),
]
const CANDIDATE_SCANS = TABLES.flatMap(entry => [
  {
    key: entry.table,
    table: entry.table,
    entityColumn: entry.entityColumn,
    predicate: 'vote.id > $2::uuid',
  },
  {
    key: `${entry.table}:scoped`,
    table: entry.table,
    entityColumn: entry.entityColumn,
    predicate: 'vote.id = ANY($2::uuid[])',
  },
])

export type VoteBallotSupersederCandidate = {
  id: string
  entity_id: string
  user_id: string
  has_older: boolean
}

export async function listVoteBallotSupersederCandidates(
  query: TransactionQuery,
  voteTable: VoteBallotTable,
  cutoffId: string,
  voteIds: readonly string[] | undefined,
  cursorVoteId: string | null,
  limit: number,
): Promise<VoteBallotSupersederCandidate[]> {
  const key = voteIds ? `${voteTable}:scoped` : voteTable
  const config = CANDIDATE_SCANS.find(candidate => candidate.key === key)
  if (!config) throw new RangeError(`Unknown ballot table: ${voteTable}`)
  const { table, entityColumn } = config
  // Scoped and cursor scans bind different values at position two.
  const parameters = voteIds
    ? [cutoffId, voteIds, limit]
    : [cutoffId, cursorVoteId ?? '00000000-0000-7000-8000-000000000000', limit]
  const { rows } = await query<VoteBallotSupersederCandidate>(
    `/* listVoteBallotCleanupCandidates */
     SELECT vote.id, vote.${entityColumn} AS entity_id, vote.user_id,
       EXISTS (
         SELECT 1 FROM ${table} older
         WHERE older.${entityColumn} = vote.${entityColumn}
           AND older.user_id = vote.user_id AND older.id < vote.id
           ${table === 'post_votes' ? 'AND older.ballot_retention_deferred_at IS NULL' : ''}
         LIMIT 1
       ) AS has_older
     FROM ${table} vote
     WHERE vote.id < $1::uuid
       AND ${config.predicate}
     ORDER BY vote.id LIMIT $3`,
    parameters,
  )
  return rows
}

export async function listOlderVoteBallots(
  query: TransactionQuery,
  voteTable: VoteBallotTable,
  superseder: VoteBallotSupersederCandidate,
  sweepCutoffId: string,
  olderLimit: number,
  replayCutoffId: string,
): Promise<{ id: string; protected_source: boolean }[]> {
  const config = TABLES.find(candidate => candidate.table === voteTable)
  if (!config) throw new RangeError(`Unknown ballot table: ${voteTable}`)
  const { table, entityColumn } = config
  const olderArguments: (string | number)[] = [
    superseder.entity_id,
    superseder.user_id,
    superseder.id,
    sweepCutoffId,
    olderLimit + 1,
  ]
  if (voteTable === 'post_votes') olderArguments.push(replayCutoffId)
  const { rows: olderCandidates } = await query<{ id: string; protected_source: boolean }>(
    `/* listOlderVoteBallotsForSuperseder */
     SELECT old.id, ${
       table === 'post_votes'
         ? 'COALESCE((\n       old.id >= $6::uuid AND old.outbound_activitypub_distributed_at IS NULL\n       AND (old.outbound_activitypub_like_activity_id IS NOT NULL\n         OR old.outbound_activitypub_original_like_activity_id IS NOT NULL)\n     ), FALSE)'
         : 'FALSE'
     } AS protected_source FROM ${table} old
     WHERE old.${entityColumn} = $1::uuid AND old.user_id = $2::uuid
       AND old.id < $3::uuid AND old.id < $4::uuid
       ${table === 'post_votes' ? 'AND old.ballot_retention_deferred_at IS NULL' : ''}
     ORDER BY old.id LIMIT $5`,
    olderArguments,
  )
  return olderCandidates
}

// Both deletes close the preceding CTE and tally post votes in the same statement.
const ballotDeletes = TABLES.map(entry => ({
  table: entry.table,
  entityColumn: entry.entityColumn,
  returning: entry.table === 'post_votes' ? 'old.id, old.score' : 'old.id',
  cteEnd:
    entry.table === 'post_votes'
      ? "), tallied AS (\n  INSERT INTO post_vote_retained_daily_counts (day, count)\n  SELECT (uuid_extract_timestamp(id) AT TIME ZONE 'UTC')::date, COUNT(*)\n  FROM deleted\n  WHERE score IS NOT NULL\n  GROUP BY 1\n  ORDER BY 1\n  ON CONFLICT (day) DO UPDATE\n    SET count = post_vote_retained_daily_counts.count + EXCLUDED.count\n  RETURNING day\n)"
      : ')',
}))

// Deferred cleanup closes its released CTE itself, so it only needs the subsequent tally.
const tallyClauses = [...ballotDeletes.map(entry => ({ table: entry.table, clause: entry.cteEnd }))]
export const POST_VOTE_RETENTION_TALLY_SQL = tallyClauses
  .find(entry => entry.table === 'post_votes')!
  .clause.slice(1)

export async function deleteSupersededVoteBallots(
  query: TransactionQuery,
  voteTable: VoteBallotTable,
  superseder: VoteBallotSupersederCandidate,
  page: readonly { id: string; protected_source: boolean }[],
) {
  const config = ballotDeletes.find(candidate => candidate.table === voteTable)
  if (!config) throw new RangeError(`Unknown ballot table: ${voteTable}`)
  const { table, entityColumn, returning, cteEnd } = config
  const { rows: deletedRows } = await query<{ deleted: number }>(
    `/* deleteSupersededVoteBallots */
     WITH deleted AS (
       DELETE FROM ${table} old
       WHERE old.${entityColumn} = $1::uuid AND old.user_id = $2::uuid
         AND old.id = ANY($3::uuid[])
         AND EXISTS (SELECT 1 FROM ${table} newer WHERE newer.id = $4::uuid
           AND newer.${entityColumn} = old.${entityColumn} AND newer.user_id = old.user_id)
       RETURNING ${returning}
     ${cteEnd}
     SELECT COUNT(*)::int AS deleted FROM deleted`,
    [
      superseder.entity_id,
      superseder.user_id,
      page.flatMap(row => (row.protected_source ? [] : [row.id])),
      superseder.id,
    ],
  )
  return deletedRows[0]?.deleted ?? 0
}
