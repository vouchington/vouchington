import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'

/** Resolve only delivery ids from the viewer's authorized page. */
export async function getDeliveryNotes(
  currentUserId: string,
  ids: string[],
  options: QueryOptions = {},
): Promise<Record<string, string>> {
  if (!ids.length) return {}
  const { rows } = await read<{ delivery_id: string; note: string }>(
    sql`/* getDeliveryNotes */
    SELECT delivery.delivery_id, distribution.note
    FROM follower_distribution_deliveries delivery
    JOIN follower_distributions distribution ON distribution.id = delivery.distribution_id
    JOIN users sender ON sender.id = distribution.sender_user_id
    WHERE delivery.recipient_user_id = ${currentUserId}
      AND delivery.delivery_id = ANY(${ids}::uuid[])
      AND distribution.note IS NOT NULL
      AND sender.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = sender.id AND lifted_at IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__block__user
        WHERE deleted_at IS NULL AND (
          (subject_id = sender.id AND object_id = delivery.recipient_user_id)
          OR (subject_id = delivery.recipient_user_id AND object_id = sender.id)
        )
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__mute__user
        WHERE deleted_at IS NULL AND subject_id = delivery.recipient_user_id AND object_id = sender.id
      )
  `,
    options,
  )
  return Object.fromEntries(rows.map(row => [row.delivery_id, row.note]))
}

export async function attachShareNotes<T extends { id: string; shared_by_id?: string }>(
  currentUserId: string,
  results: T[],
  options: QueryOptions,
) {
  const notes = await getDeliveryNotes(
    currentUserId,
    results.flatMap(row => (row.shared_by_id ? [row.id] : [])),
    options,
  )
  return results.map(row =>
    row.shared_by_id && notes[row.id] ? { ...row, note: notes[row.id] } : row,
  )
}
