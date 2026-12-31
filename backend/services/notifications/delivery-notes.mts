import { read, type QueryOptions } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { NotificationActor } from './types.mts'

/** Resolve only delivery ids from the viewer's authorized page. */
function visibleNotes(currentUserId: string, ids: SQLStatement) {
  return sql`
    SELECT ledger.delivery_id, distribution.note, distribution.sender_user_id
    FROM follower_distribution_deliveries ledger
    JOIN follower_distributions distribution ON distribution.id = ledger.distribution_id
    JOIN users sender ON sender.id = distribution.sender_user_id
    WHERE ledger.recipient_user_id = ${currentUserId}
      AND ledger.delivery_id = `.append(ids).append(sql`
      AND distribution.note IS NOT NULL
      AND sender.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = sender.id AND lifted_at IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__block__user
        WHERE deleted_at IS NULL AND (
          (subject_id = sender.id AND object_id = ledger.recipient_user_id)
          OR (subject_id = ledger.recipient_user_id AND object_id = sender.id)
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__mute__user
        WHERE deleted_at IS NULL AND subject_id = ledger.recipient_user_id AND object_id = sender.id
      )
  `)
}

export async function readNotificationActors(
  currentUserId: string,
  actorIds: string[],
  deliveryIds: string[],
  options: QueryOptions,
) {
  const actors: NotificationActor[] = []
  const notes: Record<string, string> = {}
  if (!actorIds.length) return { actors, notes }
  const query = sql`/* hydrateNotificationActors */
    SELECT actor.id, actor.username, delivery.delivery_id, delivery.note
    FROM users actor LEFT JOIN (`.append(
    visibleNotes(currentUserId, sql`ANY(${deliveryIds}::uuid[])`),
  ).append(sql`
    ) delivery ON delivery.sender_user_id = actor.id
    WHERE actor.id = ANY(${actorIds}::uuid[]) AND actor.deleted_at IS NULL`)
  const { rows } = await read<
    NotificationActor & { delivery_id: string | null; note: string | null }
  >(query, undefined, options)
  for (const { id, username, delivery_id, note } of rows) {
    actors.push({ id, username })
    if (delivery_id && note) notes[delivery_id] = note
  }
  return { actors, notes }
}

/** Project one optional note in the feed snapshot, after the delivery walk. */
export function shareNoteColumn(
  currentUserId: string | null | undefined,
  alias: 'page' | 'walk' | 'deliveries' | 'delivery',
) {
  if (!currentUserId) return sql`NULL::text AS note`
  return sql`CASE WHEN `
    .append(alias)
    .append(sql`.shared_by_id IS NOT NULL THEN (
    SELECT visible.note FROM (`)
    .append(visibleNotes(currentUserId, sql``.append(alias).append('.result_id')))
    .append(sql`
    ) visible WHERE visible.sender_user_id = `)
    .append(alias).append(sql`.shared_by_id
  ) END AS note`)
}
