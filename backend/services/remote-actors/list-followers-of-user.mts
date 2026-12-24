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

/** Most accounts of one server to look at. A server with many is likely to have a follower in these. */
export const EARLIER_ACTORS_PER_INBOX = 20

/**
 * Of these inboxes, the ones an earlier page of the same activity already reached through another
 * follower. May miss one, and then its server gets the activity twice, which it ignores.
 *
 * Counts only follows from a minute before the activity: a newer one may have landed behind the
 * cursor, or be missing from the replica, so its page may never have sent anything.
 */
export async function listInboxesReachedEarlier(
  userId: string,
  inboxUrls: readonly string[],
  cursorRemoteActorId: string,
  activityId: string,
): Promise<Set<string>> {
  // The planner must not read all actors or followers again for every inbox, as it does when statistics
  // are out of date. So each step has a LIMIT, and the cursor is compared outside the actor lookup:
  // inside, it lets the planner walk the primary key.
  const { rows } = await read<{ url: string }>(sql`/* listInboxesReachedEarlier */
    SELECT inbox.url
    FROM unnest(${inboxUrls}::text[]) AS inbox(url)
    CROSS JOIN LATERAL (
      SELECT 1
      FROM (
        SELECT ra.id
        FROM remote_actors ra
        WHERE COALESCE(ra.shared_inbox_url, ra.inbox_url) = inbox.url
          AND ra.deleted_at IS NULL
        LIMIT ${EARLIER_ACTORS_PER_INBOX}
      ) actor
      CROSS JOIN LATERAL (
        SELECT 1
        FROM relation__remote_actor__follow__user rel
        WHERE rel.subject_id = actor.id
          AND actor.id <= ${cursorRemoteActorId}
          AND rel.object_id = ${userId}
          AND rel.deleted_at IS NULL
          AND rel.inbound_follow_activity_row_id
            < fn_min_uuidv7(uuid_extract_timestamp(${activityId}::uuid) - INTERVAL '1 minute')
        LIMIT 1
      ) follow
      LIMIT 1
    ) reached`)
  return new Set(rows.map(row => row.url))
}
