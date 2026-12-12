import { read } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import sql from 'sql-template-strings'
import type { Revenue } from './types.mts'
import { calculateMembershipRevenue, type MembershipRevenueRow } from './revenue-arithmetic.mts'
import {
  DEFAULT_STRIPE_MEMBERSHIP_APPLICATION_CONTEXT,
  type StripeMembershipApplicationContext,
} from '@services/memberships/create-types'

type RevenueQueryRow = {
  active_membership_rows: Array<{ tier: string; membership_count: number }>
  membership_rows: MembershipRevenueRow[]
  upgrades: number
  downgrades: number
  cancellations: number
}

type RevenueScope = { userIds: readonly string[] }

export async function getRevenue(
  periodStart: Date,
  scope?: RevenueScope,
  context: StripeMembershipApplicationContext = DEFAULT_STRIPE_MEMBERSHIP_APPLICATION_CONTEXT,
): Promise<Revenue> {
  const statement = sql`/* getRevenue */
    WITH eligible AS (
      SELECT product.plan AS tier, product.billing_interval AS interval,
        source.source_kind, source_state.membership_product_id = m.membership_product_id AS product_matches,
        observation.membership_provider_context_id, observation.observed_price_currency_code,
        observation.observed_price_minor_units
      FROM memberships m
      INNER JOIN membership_products product ON product.id = m.membership_product_id
      INNER JOIN membership_sources source ON source.id = m.membership_source_id
      LEFT JOIN membership_source_states source_state
        ON source_state.membership_source_id = source.id
      LEFT JOIN membership_provider_observations observation
        ON observation.id = source_state.membership_provider_observation_id
      LEFT JOIN membership_provider_evidence_records evidence
        ON evidence.id = observation.membership_provider_evidence_record_id
      WHERE m.past_due_at IS NULL
        AND m.projection_ended_at IS NULL
        AND m.cancelled_at IS NULL
        AND m.expired_at IS NULL
        AND m.paused_at IS NULL
        AND (
          source.source_kind = 'direct'
          OR m.expires_at IS NULL
          OR m.expires_at > CURRENT_TIMESTAMP
        )
        AND (
          source.source_kind <> 'family'
          OR (
            source_state.cancelled_at IS NULL
            AND source_state.expired_at IS NULL
            AND source_state.past_due_at IS NULL
            AND source_state.paused_at IS NULL
            AND source_state.effective_at <= CURRENT_TIMESTAMP
            AND (source_state.expires_at IS NULL OR source_state.expires_at > CURRENT_TIMESTAMP)
            AND evidence.verified_at IS NOT NULL
            AND evidence.rejected_at IS NULL
          )
        )
  `
  if (scope) statement.append(sql` AND m.user_id = ANY(${scope.userIds}::uuid[])`)
  statement.append(sql`
    ),
    active_membership_counts AS (
      SELECT tier, COUNT(*)::INT AS membership_count
      FROM eligible GROUP BY tier
    ),
    membership_revenue AS (
      SELECT tier, interval, currency.code AS currency_code, currency.minor_unit_exponent,
        COUNT(*)::INT AS membership_count,
        SUM(observed_price_minor_units)::TEXT AS total_minor_units
      FROM eligible
      JOIN membership_provider_contexts provider_context
        ON provider_context.id = eligible.membership_provider_context_id
      JOIN currencies currency ON currency.code = eligible.observed_price_currency_code
      WHERE source_kind = 'direct' AND product_matches
        AND provider_context.provider = 'stripe'
        AND provider_context.environment = 'production'
        AND provider_context.application_id = ${context.applicationId}
      GROUP BY tier, interval, currency.code, currency.minor_unit_exponent
    ),
    change_counts AS (
      SELECT
        COUNT(*) FILTER (WHERE change_type = 'upgrade')::INT AS upgrades,
        COUNT(*) FILTER (WHERE change_type = 'downgrade')::INT AS downgrades,
        COUNT(*) FILTER (WHERE change_type = 'cancellation')::INT AS cancellations
      FROM membership_changes
      WHERE id > ${getMinUuidv7ForDate(periodStart)}
  `)
  if (scope) statement.append(sql` AND user_id = ANY(${scope.userIds}::uuid[])`)
  statement.append(sql`
    )
    SELECT
      COALESCE(
        (
          SELECT JSONB_AGG(
            JSONB_BUILD_OBJECT('tier', tier, 'membership_count', membership_count)
            ORDER BY tier
          )
          FROM active_membership_counts
        ),
        '[]'::JSONB
      ) AS active_membership_rows,
      COALESCE(
        (
          SELECT JSONB_AGG(
            JSONB_BUILD_OBJECT(
              'tier', tier,
              'interval', interval,
              'currency_code', currency_code,
              'minor_unit_exponent', minor_unit_exponent,
              'membership_count', membership_count,
              'total_minor_units', total_minor_units
            )
            ORDER BY tier, interval, currency_code
          )
          FROM membership_revenue
        ),
        '[]'::JSONB
      ) AS membership_rows,
      upgrades,
      downgrades,
      cancellations
    FROM change_counts
  `)
  const { rows } = await read<RevenueQueryRow>(statement)
  const row = rows[0]
  const membershipRows = row?.membership_rows ?? []
  const { mrrByCurrency } = calculateMembershipRevenue(membershipRows)
  const activeMembershipRows = row?.active_membership_rows ?? []
  const membershipsByTier = Object.fromEntries(
    activeMembershipRows.map(active => [active.tier, active.membership_count]),
  )
  const activeMemberships = activeMembershipRows.reduce(
    (total, active) => total + active.membership_count,
    0,
  )

  const cancellations = row?.cancellations ?? 0
  return {
    active_memberships: activeMemberships,
    memberships_by_tier: membershipsByTier,
    mrr_by_currency: mrrByCurrency,
    upgrades: row?.upgrades ?? 0,
    downgrades: row?.downgrades ?? 0,
    cancellations,
    churn_rate:
      activeMemberships + cancellations > 0
        ? cancellations / (activeMemberships + cancellations)
        : 0,
  }
}
