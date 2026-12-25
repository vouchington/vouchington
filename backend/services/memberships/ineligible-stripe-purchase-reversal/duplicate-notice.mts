import { write } from '@data-stores/psql'
import onError from '@modules/on-error'
import { enqueueBulkDeliverNotificationPushIntents } from '@queues/notifications/enqueues'
import sql from 'sql-template-strings'

/**
 * Tells a member that their second Stripe membership was cancelled and is being refunded in full.
 * One notice per cancelled subscription, even after it is dismissed. A deleted account gets none.
 */
export async function notifyMembershipDuplicateCancelled(input: {
  bindingId: string
  lineageId: string
  keptPlan: 'plus' | 'pro'
}): Promise<void> {
  const { rows } = await write<{ user_id: string; id: string }>(
    sql`/* notifyMembershipDuplicateCancelled */
      INSERT INTO notifications (user_id, entity_type, kind, params, event_key, target_path)
      SELECT binding.user_id, 'membership', 'membership_duplicate_cancelled',
        jsonb_build_object('plan', ${input.keptPlan}::text),
        ${`membership-duplicate-cancelled:${input.lineageId}`}, '/my/membership'
      FROM membership_lineage_bindings binding
      INNER JOIN users recipient ON recipient.id = binding.user_id
      WHERE binding.id = ${input.bindingId} AND recipient.deleted_at IS NULL
      ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING
      RETURNING user_id, id`,
  )
  if (rows.length === 0) return
  // Push recovery re-enqueues the notice's durable intent, so a failed enqueue must not fail the reversal.
  try {
    await enqueueBulkDeliverNotificationPushIntents(
      rows.map(row => ({ userId: row.user_id, notificationId: row.id })),
    )
  } catch (err) {
    onError(err instanceof Error ? err : new Error(String(err)))
  }
}
