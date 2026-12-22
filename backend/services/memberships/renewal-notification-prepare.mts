import type { RenewalBusinessTime } from './renewal-business-time.mts'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function prepareRenewalPriceIncreaseNotifications(
  users: readonly {
    membership_id: string
    user_id: string
    membership_provider_observation_id: string
  }[],
  time?: RenewalBusinessTime,
): Promise<Map<string, string>> {
  const membershipIds = users.map(user => user.membership_id)
  const userIds = users.map(user => user.user_id)
  const observationIds = users.map(user => user.membership_provider_observation_id)
  const observedAt = time?.iso ?? null
  const { rows } = await write<{
    membership_id: string
    generation: string
  }>(sql`/* prepareRenewalPriceIncreaseNotifications */
    WITH candidate AS (
      SELECT m.id AS membership_id, observation.id AS membership_provider_observation_id
    FROM unnest(${membershipIds}::uuid[], ${userIds}::uuid[], ${observationIds}::uuid[])
      AS input(membership_id, user_id, observation_id)
    JOIN memberships m ON m.id = input.membership_id AND m.user_id = input.user_id
    CROSS JOIN membership_source_states state
    INNER JOIN membership_provider_observations observation
      ON observation.id = state.membership_provider_observation_id
      AND observation.membership_provider_lineage_id = state.membership_provider_lineage_id
      AND observation.membership_product_id = state.membership_product_id
      AND observation.source_kind = 'direct' AND observation.should_auto_renew = true
    INNER JOIN membership_provider_evidence_records evidence
      ON evidence.id = observation.membership_provider_evidence_record_id
      AND evidence.verified_at IS NOT NULL AND evidence.rejected_at IS NULL
    INNER JOIN membership_products current_product
      ON current_product.id = state.membership_product_id
    INNER JOIN membership_products renewal_product
      ON renewal_product.id = observation.renewal_membership_product_id
      AND renewal_product.plan = current_product.plan
      AND renewal_product.billing_interval = current_product.billing_interval
    WHERE observation.id = input.observation_id
      AND state.membership_source_id = m.membership_source_id
      AND state.membership_product_id = m.membership_product_id
      AND state.source_kind = 'direct' AND state.should_auto_renew = true
      AND state.cancelled_at IS NULL AND state.past_due_at IS NULL
      AND state.expires_at > COALESCE(${observedAt}::timestamptz, CURRENT_TIMESTAMP)
      AND observation.cancelled_at IS NULL AND observation.past_due_at IS NULL
      AND observation.expires_at > COALESCE(${observedAt}::timestamptz, CURRENT_TIMESTAMP)
      AND m.projection_ended_at IS NULL AND m.cancelled_at IS NULL
      AND m.expired_at IS NULL AND m.past_due_at IS NULL AND m.paused_at IS NULL
      AND m.should_cancel_at_period_end = false
      AND m.expires_at > COALESCE(${observedAt}::timestamptz, CURRENT_TIMESTAMP)
      AND observation.renewal_effective_at > COALESCE(${observedAt}::timestamptz, CURRENT_TIMESTAMP)
      AND observation.renewal_effective_at <= COALESCE(${observedAt}::timestamptz, CURRENT_TIMESTAMP) + INTERVAL '30 days'
      AND observation.renewal_price_currency_code = observation.observed_price_currency_code
      AND observation.renewal_price_minor_units > observation.observed_price_minor_units

    )
    INSERT INTO membership_renewal_price_increase_notification_work_items AS work (
      membership_id, membership_provider_observation_id
    ) SELECT membership_id, membership_provider_observation_id FROM candidate
    ORDER BY membership_id ASC NULLS LAST
    ON CONFLICT (membership_id) DO UPDATE SET
      membership_provider_observation_id = EXCLUDED.membership_provider_observation_id,
      generation = work.generation + CASE WHEN fn_membership_renewal_snapshot_changed(
        work.membership_provider_observation_id, EXCLUDED.membership_provider_observation_id)
        THEN 1 ELSE 0 END,
      attempt_count = CASE WHEN work.membership_provider_observation_id IS DISTINCT FROM EXCLUDED.membership_provider_observation_id
        THEN 0 ELSE work.attempt_count END,
      lease_token = NULL, leased_at = NULL, lease_expires_at = NULL,
      delivery_attempted_at = NULL, completed_at = NULL, available_at = clock_timestamp()
    WHERE (
      fn_membership_renewal_snapshot_changed(work.membership_provider_observation_id,
        EXCLUDED.membership_provider_observation_id)
      AND (work.lease_token IS NULL OR work.lease_expires_at <= clock_timestamp() )
    ) OR (work.completed_at IS NULL AND work.delivery_attempted_at IS NULL
      AND (work.lease_token IS NULL OR work.lease_expires_at <= clock_timestamp()))
    RETURNING membership_id, generation::text
  `)
  return new Map(rows.map(row => [row.membership_id, row.generation]))
}
