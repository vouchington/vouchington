import type { TransactionQuery } from '@data-stores/psql'

export async function readTerminalActivityIdentitiesForTest(
  query: TransactionQuery,
  activityIds: readonly string[],
): Promise<{ id: string; activityId: string; terminalAt: Date | null }[]> {
  const { rows } = await query<{ id: string; activityId: string; terminalAt: Date | null }>(
    `/* readTerminalActivityIdentitiesForTest */
     SELECT id, activity_id AS "activityId", undone_at AS "terminalAt"
     FROM activitypub_remote_follow_activities WHERE activity_id = ANY($1::text[])
     ORDER BY id`,
    [activityIds],
  )
  return rows
}

export async function setTerminalActivityTimeForTest(
  query: TransactionQuery,
  activityId: string,
  at: Date,
): Promise<void> {
  const { rowCount } = await query(
    `/* setTerminalActivityTimeForTest */
     UPDATE activitypub_remote_follow_activities SET undone_at = $2::timestamptz
     WHERE activity_id = $1 AND undone_at IS NOT NULL`,
    [activityId, at],
  )
  if (rowCount !== 1) throw new Error('Expected one owned terminal identity')
}

/** Adds only a fixture-id restriction before the real capped production candidate scan. */
export function scopeTerminalActivityQueryForTest<Query extends TransactionQuery>(
  query: Query,
  ids: readonly string[],
): Query {
  return new Proxy(query, {
    apply(target, thisArgument, args: Parameters<TransactionQuery>) {
      const [statement, values] = args
      if (typeof statement !== 'string') throw new Error('Expected a named terminal cleanup query')
      if (!statement.includes('/* deleteTerminalFollowIdentityPage */')) {
        throw new Error('Unexpected terminal cleanup query')
      }
      const selector = 'WHERE undone_at < $1::timestamptz'
      if (
        !statement.includes('FROM activitypub_remote_follow_activities') ||
        !statement.includes(selector) ||
        !statement.includes('LIMIT $2')
      ) {
        throw new Error('Terminal activity cleanup lost its reviewed selector')
      }
      return Reflect.apply(target, thisArgument, [
        statement.replace(selector, `${selector} AND id = ANY($3::uuid[])`),
        [...(values ?? []), ids],
      ])
    },
  })
}

export async function readFollowCyclePointerForTest(
  query: TransactionQuery,
  actorId: string,
  userId: string,
): Promise<
  | { subject_id: string; object_id: string; inbound_follow_activity_row_id: string | null }
  | undefined
> {
  const { rows } = await query<{
    subject_id: string
    object_id: string
    inbound_follow_activity_row_id: string | null
  }>(
    `/* readFollowCyclePointerForTest */
     SELECT subject_id, object_id, inbound_follow_activity_row_id
     FROM relation__remote_actor__follow__user
     WHERE subject_id = $1::uuid AND object_id = $2::uuid LIMIT 1`,
    [actorId, userId],
  )
  return rows[0]
}
