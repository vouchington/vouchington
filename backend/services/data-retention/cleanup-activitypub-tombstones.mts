import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getTerminalActivityIdentityRetentionDays } from '@services/ap-inbox-activities/config'
import { runBoundedBatches } from './run-bounded-batches.mts'

/** Active Follow cycles remain domain facts; each terminal page expires beyond the replay horizon. */
export async function cleanupActivityPubTerminalIdentities(options: {
  batchSize: number
  maxBatches: number
  now?: Date
}): Promise<{ deleted: number; hasMore: boolean }> {
  return cleanupActivityPubTerminalIdentityPages(options, beginTransaction)
}

/** Each caller supplies a real transaction opener; the bounded SQL stays here. */
export async function cleanupActivityPubTerminalIdentityPages(
  options: { batchSize: number; maxBatches: number; now?: Date },
  openTransaction: typeof beginTransaction,
): Promise<{ deleted: number; hasMore: boolean }> {
  const cutoff = new Date(
    (options.now ?? new Date()).getTime() - getTerminalActivityIdentityRetentionDays() * 86_400_000,
  )
  // no-mistakes-disable-next-line query-reached-per-item: each capped page commits before the next so retention never holds locks across pages.
  return runBoundedBatches(options, async batchSize => {
    await using query = await openTransaction()
    const deleted = await cleanupActivityPubTerminalIdentityPage(query, cutoff, batchSize)
    await query.commit()
    return deleted
  })
}

export async function cleanupActivityPubTerminalIdentityPage(
  query: TransactionQuery,
  cutoff: Date,
  batchSize: number,
): Promise<number> {
  const { rowCount } = await query(
    `/* deleteTerminalFollowIdentityPage */
     DELETE FROM activitypub_remote_follow_activities target
     WHERE target.id = ANY(ARRAY(
       SELECT id FROM activitypub_remote_follow_activities
       WHERE undone_at < $1::timestamptz ORDER BY undone_at, id LIMIT $2
     ))
     AND target.undone_at < $1::timestamptz`,
    [cutoff, batchSize],
  )
  return rowCount ?? 0
}
