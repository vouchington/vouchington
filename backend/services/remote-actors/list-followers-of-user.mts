import { read, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type RemoteFollowerInboxRow = {
  remoteActorId: string
  inboxUrl: string | null
}

// Returns one strict keyset page of follower candidates. Eligibility is deliberately resolved only
// after the bounded candidate list: a deleted candidate has a null inbox but remains in
// the page so callers can commit their cursor and cannot stall behind it. Delivery itself refuses a
// blocked server.
export async function listRemoteFollowerInboxPage(
  userId: string,
  afterRemoteActorId: string | null,
  limit: number,
  options: { query?: QueryExecutor } = {},
): Promise<RemoteFollowerInboxRow[]> {
  const query = options.query ?? read
  const statement = sql`candidate_followers AS MATERIALIZED (
      SELECT rel.subject_id
      FROM relation__remote_actor__follow__user rel
      WHERE rel.object_id = ${userId}
        AND rel.deleted_at IS NULL`
  if (afterRemoteActorId) statement.append(sql` AND rel.subject_id > ${afterRemoteActorId}`)
  statement.append(sql`
      ORDER BY rel.object_id, rel.subject_id
      LIMIT ${limit}
    )
    SELECT candidate.subject_id AS remote_actor_id,
      COALESCE(ra.shared_inbox_url, ra.inbox_url) AS inbox_url
    FROM candidate_followers candidate
    LEFT JOIN LATERAL (
      SELECT ra.inbox_url, ra.shared_inbox_url
      FROM remote_actors ra
      WHERE ra.id = candidate.subject_id AND ra.deleted_at IS NULL
      LIMIT 1
    ) ra ON true
    ORDER BY candidate.subject_id
  `)
  const select = (execute: QueryExecutor) =>
    execute<{
      remote_actor_id: string
      inbox_url: string | null
    }>(`/* listRemoteFollowerInboxPage */\n    WITH ${statement.text}`, statement.values)
  const { rows } = await select(query)
  return rows.map(row => ({ remoteActorId: row.remote_actor_id, inboxUrl: row.inbox_url }))
}
