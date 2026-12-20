import type { TransactionQuery } from '@data-stores/psql'

export type VoteBallotCleanupCursor = {
  cursor_vote_id: string | null
  sweep_cutoff_id: string | null
}

export async function readVoteBallotCleanupCursor(
  query: TransactionQuery,
  voteTable: string,
  cutoffId: string,
): Promise<VoteBallotCleanupCursor> {
  await query(
    `/* ensureVoteBallotCleanupCursor */ INSERT INTO vote_ballot_cleanup_cursors (family, sweep_cutoff_id)
     VALUES ($1::vote_ballot_cleanup_families, $2::uuid) ON CONFLICT DO NOTHING`,
    [voteTable, cutoffId],
  )
  const { rows } = await query<VoteBallotCleanupCursor>(
    `/* readVoteBallotCleanupCursor */
     SELECT cursor_vote_id, sweep_cutoff_id
     FROM vote_ballot_cleanup_cursors WHERE family = $1::vote_ballot_cleanup_families`,
    [voteTable],
  )
  return rows[0]!
}

export async function checkpointVoteBallotCleanupCursor(
  query: TransactionQuery,
  voteTable: string,
  cursor: VoteBallotCleanupCursor,
  cutoffId: string,
  cursorVoteId: string | null,
  hasMore = true,
): Promise<void> {
  await query(
    `/* checkpointVoteBallotCleanupCursor */ UPDATE vote_ballot_cleanup_cursors
     SET cursor_vote_id = $2,
       sweep_cutoff_id = CASE WHEN $3::boolean THEN $4::uuid ELSE NULL END
     WHERE family = $1::vote_ballot_cleanup_families
       AND cursor_vote_id IS NOT DISTINCT FROM $5::uuid
       AND sweep_cutoff_id IS NOT DISTINCT FROM $6::uuid`,
    [voteTable, cursorVoteId, hasMore, cutoffId, cursor.cursor_vote_id, cursor.sweep_cutoff_id],
  )
}
