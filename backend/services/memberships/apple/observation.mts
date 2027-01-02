import { createHash } from 'node:crypto'
import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { AppleMembershipObservation } from './types.mts'

export async function acceptAndInsertAppleObservation(
  query: QueryExecutor,
  context: {
    applicationId: string
    environment: 'test' | 'production'
    lineageId: string
  },
  mapping: {
    membershipProviderProductId: string
    membershipProductId: string
  },
  evidenceId: string,
  observation: AppleMembershipObservation,
  providerOrder: number,
): Promise<string | null> {
  const { rows: evidenceRows } = await query<{
    membership_provider_context_id: string
  }>(sql`/* acceptAppleNotificationEvidence */
    UPDATE membership_provider_evidence_records SET verified_at = CURRENT_TIMESTAMP
    WHERE id = ${evidenceId} AND verified_at IS NULL AND rejected_at IS NULL
    RETURNING membership_provider_context_id`)
  if (!evidenceRows[0]) return null
  return insertAppleObservation(query, {
    contextId: evidenceRows[0].membership_provider_context_id,
    lineageId: context.lineageId,
    evidenceId,
    mapping,
    observation,
    historyOrder: providerOrder,
  })
}

export async function insertAppleObservation(
  query: QueryExecutor,
  options: {
    contextId: string
    lineageId: string
    evidenceId: string
    mapping: { membershipProviderProductId: string; membershipProductId: string }
    observation: AppleMembershipObservation
    historyOrder?: number
  },
): Promise<string | null> {
  const { contextId, lineageId, evidenceId, mapping, observation, historyOrder } = options
  const { providerOrder, providerRevision } = appleObservationKey(observation, historyOrder)
  const { rows } = await query(sql`/* insertAppleMembershipObservation */
    INSERT INTO membership_provider_observations (
      membership_provider_context_id, membership_provider_evidence_record_id,
      membership_provider_lineage_id, membership_provider_product_id, membership_product_id,
      provider_revision, provider_order, terminal_at, source_kind, effective_at, expires_at,
      cancelled_at, expired_at, should_auto_renew
    ) VALUES (
      ${contextId}, ${evidenceId},
      ${lineageId}, ${mapping.membershipProviderProductId}, ${mapping.membershipProductId},
      ${providerRevision}, ${providerOrder}, ${observation.terminalAt},
      ${observation.sourceKind}, ${observation.effectiveAt}, ${observation.expiresAt},
      ${observation.lifecycle === 'revoked' ? observation.terminalAt : null},
      ${observation.lifecycle === 'expired' ? observation.terminalAt : null}, false
    ) ON CONFLICT (membership_provider_lineage_id, provider_revision, provider_order)
      DO NOTHING
    RETURNING id`)
  if (rows[0]) return (rows[0] as { id: string }).id
  // A family receipt has no direct account token. Never reuse another recipient's observation.
  if (observation.sourceKind === 'family' && historyOrder === undefined) return null
  const { rows: existingRows } = await query(sql`/* getAppleMembershipObservation */
    SELECT id FROM membership_provider_observations
    WHERE membership_provider_lineage_id = ${lineageId}
      AND provider_revision = ${providerRevision}
      AND provider_order = ${providerOrder}
      AND source_kind = ${observation.sourceKind}
      AND membership_product_id = ${mapping.membershipProductId}
      AND membership_provider_product_id = ${mapping.membershipProviderProductId}
      AND expires_at = ${observation.expiresAt}
      AND terminal_at IS NOT DISTINCT FROM ${observation.terminalAt}::timestamptz
`)
  return (existingRows[0] as { id: string } | undefined)?.id ?? null
}

// Both direct paths feed the same (order, revision) comparison in membership_source_states.
// A newly signed old purchase must not replace a renewal. Within a purchase, status from Apple
// and signed revocations outrank date-only receipt inferences (notably during billing grace).
// Then compare signed time, preferring a terminal state on a tie. Bound the opaque id by hashing it.
function appleObservationKey(observation: AppleMembershipObservation, historyOrder?: number) {
  if (observation.sourceKind === 'family')
    return { providerOrder: historyOrder ?? 0, providerRevision: observation.providerEventId }
  const authoritative = historyOrder !== undefined || observation.lifecycle === 'revoked' ? 1 : 0
  const state = { active: 0, expired: 1, revoked: 2 }[observation.lifecycle]
  const transaction = createHash('sha256').update(observation.providerEventId).digest('hex')
  return {
    providerOrder: observation.effectiveAt.getTime(),
    providerRevision: `${authoritative}:${observation.signedAt.toISOString()}:${state}:${transaction}`,
  }
}
