import { read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

// How long a server may stay silent after a member left before it is given up.
const DEPARTURE_RETRY_DAYS = 30
// A delivery that was running when the member left may still record its server.
const DEPARTURE_SETTLE_MINUTES = 60

export type RecipientInbox = { id: string; inbox_url: string }

/** Remembers a server before anything is sent to it, so a crash cannot lose track of a copy. */
export async function recordRecipientInbox(userId: string, inboxUrl: string): Promise<void> {
  await write(sql`/* recordRecipientInbox */
    INSERT INTO activitypub_recipient_inboxes (user_id, inbox_url)
    VALUES (${userId}, ${inboxUrl})
    ON CONFLICT (user_id, inbox_url) DO NOTHING
  `)
}

/** The follower's server, by its shared inbox where it has one: that is where posts will go. */
export async function recordFollowerServer(userId: string, actorUri: string): Promise<void> {
  await write(sql`/* recordFollowerServer */
    INSERT INTO activitypub_recipient_inboxes (user_id, inbox_url)
    SELECT ${userId}, COALESCE(actor.shared_inbox_url, actor.inbox_url)
    FROM remote_actor_identities identity
    JOIN remote_actors actor ON actor.id = identity.id
    WHERE identity.actor_uri = ${actorUri} AND actor.deleted_at IS NULL
    ON CONFLICT (user_id, inbox_url) DO NOTHING
  `)
}

export async function listRecipientInboxPage(
  userId: string,
  afterId: string | null,
  limit: number,
): Promise<RecipientInbox[]> {
  const statement = sql`/* listRecipientInboxPage */
    SELECT id, inbox_url FROM activitypub_recipient_inboxes
    WHERE user_id = ${userId}`
  if (afterId) statement.append(sql` AND id > ${afterId}`)
  statement.append(sql` ORDER BY id LIMIT ${limit}`)
  const { rows } = await write<RecipientInbox>(statement)
  return rows
}

export async function removeRecipientInbox(userId: string, inboxUrl: string): Promise<void> {
  await write(sql`/* removeRecipientInbox */
    DELETE FROM activitypub_recipient_inboxes
    WHERE user_id = ${userId} AND inbox_url = ${inboxUrl}
  `)
}

/**
 * Gives up on servers that did not answer for a month. Returns how many were removed. The list of
 * members came from a replica, so a member who opted in again since then is left out here.
 */
export async function removeRecipientInboxBatch(
  userIds: readonly string[],
  limit: number,
): Promise<number> {
  const { rowCount } = await write(sql`/* removeRecipientInboxBatch */
    DELETE FROM activitypub_recipient_inboxes
    WHERE id IN (
      SELECT recipient.id
      FROM activitypub_recipient_inboxes recipient
      JOIN users member ON member.id = recipient.user_id
      WHERE recipient.user_id = ANY(${userIds}::uuid[])
        AND NOT member.is_fediverse_federation_enabled
        AND member.fediverse_federation_changed_at < CURRENT_TIMESTAMP
          - make_interval(days => ${DEPARTURE_RETRY_DAYS})
      ORDER BY recipient.user_id, recipient.id LIMIT ${limit}
    )
  `)
  return rowCount ?? 0
}

export type DepartedMember = { id: string; is_expired: boolean; has_servers: boolean }

/**
 * Members who opted out or deleted their account and are not settled yet. A settled one leaves the
 * index this walks, so the work does not grow with everyone who ever left.
 */
export async function listDepartedMembers(
  afterUserId: string | null,
  limit: number,
): Promise<DepartedMember[]> {
  const statement = sql`/* listDepartedMembers */
    SELECT member.id,
      member.fediverse_federation_changed_at < CURRENT_TIMESTAMP
        - make_interval(days => ${DEPARTURE_RETRY_DAYS}) AS is_expired,
      EXISTS (
        SELECT 1 FROM activitypub_recipient_inboxes recipient WHERE recipient.user_id = member.id
      ) AS has_servers
    FROM users member
    WHERE NOT member.is_fediverse_federation_enabled
      AND member.fediverse_federation_changed_at IS NOT NULL`
  if (afterUserId) statement.append(sql` AND member.id > ${afterUserId}`)
  statement.append(sql` ORDER BY member.id LIMIT ${limit}`)
  const { rows } = await read<DepartedMember>(statement)
  return rows
}

/** Ends a departure once no server is left to tell. Checked again here: the list was a replica's. */
export async function settleDepartures(userIds: readonly string[]): Promise<void> {
  await write(sql`/* settleDepartures */
    UPDATE users member SET fediverse_federation_changed_at = NULL
    WHERE member.id = ANY(${userIds}::uuid[])
      AND NOT member.is_fediverse_federation_enabled
      AND member.fediverse_federation_changed_at < CURRENT_TIMESTAMP
        - make_interval(mins => ${DEPARTURE_SETTLE_MINUTES})
      AND NOT EXISTS (
        SELECT 1 FROM activitypub_recipient_inboxes recipient WHERE recipient.user_id = member.id
      )
  `)
}
