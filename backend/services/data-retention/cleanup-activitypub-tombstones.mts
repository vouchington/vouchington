import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { getTerminalActivityIdentityRetentionDays } from '@services/ap-inbox-activities/config'
import { runBoundedBatches } from './run-bounded-batches.mts'

type Kind = 'follow' | 'like'
type RunInTransaction = <Result>(
  operation: (query: TransactionQuery) => Promise<Result>,
) => Promise<Result>

/** Active cycles remain domain facts; each terminal page expires beyond the replay horizon. */
export async function cleanupActivityPubTerminalIdentities(
  kind: Kind,
  options: { batchSize: number; maxBatches: number; now?: Date },
): Promise<{ deleted: number; hasMore: boolean }> {
  return cleanupActivityPubTerminalIdentityPages(kind, options, beginTransaction)
}

/** Each caller supplies a real transaction opener; family mapping and bounded SQL stay here. */
export async function cleanupActivityPubTerminalIdentityPages(
  kind: Kind,
  options: { batchSize: number; maxBatches: number; now?: Date },
  openTransaction: typeof beginTransaction,
): Promise<{ deleted: number; hasMore: boolean }> {
  const cutoff = new Date(
    (options.now ?? new Date()).getTime() - getTerminalActivityIdentityRetentionDays() * 86_400_000,
  )
  const runInTransaction: RunInTransaction = async operation => {
    await using query = await openTransaction()
    const result = await operation(query)
    await query.commit()
    return result
  }
  // no-mistakes-disable-next-line query-reached-per-item: Like pages commit payload deletion before deleting identities so retention never holds a payload lock while waiting for its identity.
  return runBoundedBatches(options, batchSize =>
    cleanupActivityPubTerminalIdentityPage(runInTransaction, kind, cutoff, batchSize),
  )
}

export async function cleanupActivityPubTerminalIdentityPage(
  runInTransaction: RunInTransaction,
  kind: Kind,
  cutoff: Date,
  batchSize: number,
): Promise<number> {
  if (kind === 'follow') {
    return runInTransaction(async query => {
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
    })
  }

  // Undo(Like) writes the identity before its payload. Commit payload deletion before
  // touching identities so the sweep never holds a payload while waiting for its identity.
  const ids = await runInTransaction(async query => {
    const { rows } = await query<{ id: string }>(
      `/* deleteTerminalActivityLikePayloadPage */
       WITH candidates AS MATERIALIZED (
         SELECT id FROM activitypub_post_like_activities
         WHERE undone_at < $1::timestamptz ORDER BY undone_at, id LIMIT $2
       ), deleted_payloads AS (
         DELETE FROM activitypub_post_likes
         WHERE id = ANY(ARRAY(SELECT id FROM candidates)) AND deleted_at IS NOT NULL
       )
       SELECT id FROM candidates`,
      [cutoff, batchSize],
    )
    return rows.map(row => row.id)
  })
  if (ids.length === 0) return 0

  // Undo can recreate a payload after the DELETE snapshot. Retry its PostgreSQL
  // RESTRICT violation once, then leave a still-contested page for the daily sweep.
  const deleteIdentities = () =>
    runInTransaction(async query => {
      const { rowCount } = await query(
        `/* deleteTerminalLikeIdentityPage */
         DELETE FROM activitypub_post_like_activities target
         WHERE target.id = ANY($1::uuid[]) AND target.undone_at < $2::timestamptz
           AND NOT EXISTS (SELECT 1 FROM activitypub_post_likes child WHERE child.id = target.id)`,
        [ids, cutoff],
      )
      return rowCount ?? 0
    }).catch((err: unknown) => {
      if (
        err instanceof Error &&
        'code' in err &&
        err.code === '23001' &&
        'constraint' in err &&
        err.constraint === 'fk_activitypub_post_likes__activity_scope'
      ) {
        return undefined
      }
      throw err
    })
  return (await deleteIdentities()) ?? (await deleteIdentities()) ?? 0
}
