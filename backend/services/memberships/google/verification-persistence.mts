import { finalizePendingMembershipVerification } from '../verification-work.mts'
import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import { decryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import { GooglePlayLineageConflictError } from './lineage.mts'
import { getGooglePlayLineItemProduct } from './subscription-verifier.mts'
import type { GooglePlayMembershipObservation, GooglePlaySubscriptionV2 } from './types.mts'
import type { Context } from './process-verification-types.mts'
export async function allocateGooglePlayObservationOrder(): Promise<number> {
  const { rows } = await write<{ provider_order: string }>(
    sql`/* allocateGooglePlayObservationOrder */ SELECT nextval('membership_google_play_observation_order_seq') AS provider_order`,
  )
  const value = Number(rows[0]?.provider_order)
  if (!Number.isSafeInteger(value)) throw new Error('Google Play observation order exhausted')
  return value
}
export async function terminalizeGooglePlayConflict(
  id: string,
  reason: 'wrong_account' | 'competing_direct_source',
): Promise<void> {
  await using query = await beginTransaction()
  if (!(await finalizePendingMembershipVerification(query, id, 'conflict', reason))) return
  await query.commit()
}
export function getPurchaseToken(context: Context): string | null {
  const plaintext = decryptSecret(
    context.encryptedEvidence.toString(),
    `membership-provider-evidence:google_play:${context.evidenceLookupSha256}`,
  )
  try {
    const value = JSON.parse(plaintext) as { purchase_token?: unknown }
    return typeof value.purchase_token === 'string' && value.purchase_token.trim()
      ? value.purchase_token
      : null
  } catch {
    return null
  }
}
type GooglePlayMapping = {
  membershipProductId: string
  membershipProviderProductId: string
  providerProductId: string
  basePlanId: string | null
  offerId: string | null
}

export async function getMapping(
  context: Context,
  subscription: GooglePlaySubscriptionV2,
  query: QueryExecutor,
): Promise<GooglePlayMapping | null> {
  const lineItems = subscription.lineItems ?? []
  const exactProducts = lineItems.map(getGooglePlayLineItemProduct)
  const deferredProductIds = lineItems
    .map(item => item.deferredItemReplacement?.productId)
    .filter(id => id !== undefined)
  const candidateProductIds = [
    ...exactProducts.map(item => item.providerProductId).filter(id => id !== undefined),
    ...deferredProductIds,
  ]
  if (candidateProductIds.length === 0) return null

  // Exact matches win by mapping ID. Two deferred matches are enough to reject ambiguity.
  const {
    rows: [first, second],
  } = await query<GooglePlayMapping & { exact: boolean | null }>(
    sql`/* getGooglePlayVerificationMapping */
      SELECT mapping.id AS "membershipProviderProductId",
        mapping.membership_product_id AS "membershipProductId",
        mapping.provider_product_id AS "providerProductId",
        mapping.base_plan_id AS "basePlanId", mapping.offer_id AS "offerId", exact.matched AS exact
      FROM membership_provider_products mapping
      LEFT JOIN LATERAL (
        SELECT TRUE AS matched
        FROM jsonb_to_recordset(${JSON.stringify(exactProducts)}::jsonb)
          AS item("providerProductId" text, "basePlanId" text, "offerId" text)
        WHERE item."providerProductId" = mapping.provider_product_id
          AND item."basePlanId" IS NOT DISTINCT FROM mapping.base_plan_id
          AND item."offerId" IS NOT DISTINCT FROM mapping.offer_id
        LIMIT 1
      ) exact ON TRUE
      WHERE mapping.membership_provider_context_id = ${context.providerContextId}::uuid
        AND mapping.provider_product_id = ANY(${candidateProductIds}::text[])
        AND (exact.matched IS TRUE OR mapping.provider_product_id = ANY(${deferredProductIds}::text[]))
        AND (${context.purchaseIntentId}::uuid IS NULL OR mapping.id = (
          SELECT membership_provider_product_id FROM membership_purchase_intents
          WHERE id = ${context.purchaseIntentId}::uuid AND user_id = ${context.userId}
            AND membership_provider_context_id = ${context.providerContextId}::uuid
        ))
      ORDER BY exact.matched DESC NULLS LAST, mapping.id ASC
      LIMIT 2`,
  )
  if (!first || (!first.exact && second)) return null
  const { exact: _exact, ...mapping } = first
  return mapping
}
export async function acceptObservation(
  context: Context,
  lineageId: string,
  mapping: { membershipProductId: string; membershipProviderProductId: string },
  observation: GooglePlayMembershipObservation,
  query: QueryExecutor,
): Promise<string> {
  if (context.evidenceVerifiedAt) {
    if (context.evidenceLineageId !== lineageId) throw new GooglePlayLineageConflictError()
    const { rows: existingEvidenceObservation } = await query<{
      id: string
      membership_provider_product_id: string
    }>(sql`
      /* findGooglePlayObservationForVerifiedEvidence */
      SELECT id, membership_provider_product_id FROM membership_provider_observations
      WHERE membership_provider_evidence_record_id = ${context.evidenceId}
        AND membership_provider_context_id = ${context.providerContextId}::UUID
        AND membership_provider_lineage_id = ${lineageId}`)
    const existingObservation = existingEvidenceObservation[0]
    if (existingObservation) {
      if (
        existingObservation.membership_provider_product_id !== mapping.membershipProviderProductId
      )
        throw new GooglePlayLineageConflictError()
      return existingObservation.id
    }
  } else {
    const { rowCount } = await query(
      sql`/* acceptGooglePlayVerificationEvidence */ UPDATE membership_provider_evidence_records
        SET membership_provider_lineage_id = ${lineageId}, verified_at = CURRENT_TIMESTAMP
        WHERE id = ${context.evidenceId} AND verified_at IS NULL AND rejected_at IS NULL
          AND (membership_provider_lineage_id IS NULL OR membership_provider_lineage_id = ${lineageId})`,
    )
    if (rowCount !== 1) throw new GooglePlayLineageConflictError()
  }
  const { rows: matching } = await query<{ id: string }>(sql`/* findMatchingGooglePlayObservation */
    SELECT id FROM (
      SELECT id, membership_provider_product_id, provider_revision, expires_at, terminal_at, cancelled_at, expired_at, paused_at, should_auto_renew
      FROM membership_provider_observations
      WHERE membership_provider_lineage_id = ${lineageId} AND membership_provider_context_id = ${context.providerContextId}::UUID
      ORDER BY provider_order DESC LIMIT 1
    ) latest
    WHERE membership_provider_product_id = ${mapping.membershipProviderProductId}
      AND provider_revision = ${observation.providerRevision}
      AND expires_at IS NOT DISTINCT FROM ${observation.expiresAt}
      AND terminal_at IS NOT DISTINCT FROM ${observation.terminalAt}
      AND cancelled_at IS NOT DISTINCT FROM ${observation.lifecycle === 'revoked' ? observation.terminalAt : null}
      AND expired_at IS NOT DISTINCT FROM ${observation.lifecycle === 'expired' ? observation.terminalAt : null}
      AND paused_at IS NOT DISTINCT FROM ${observation.lifecycle === 'paused' ? (observation.terminalAt ?? observation.effectiveAt) : null}
      AND should_auto_renew = ${observation.autoRenews}
    `)
  if (matching[0]) return matching[0].id
  const initialEffectiveAt = observation.effectiveAt
    ? null
    : (
        await query<{ effective_at: Date }>(sql`/* findGooglePlayInitialEffectiveAt */
          SELECT effective_at FROM membership_provider_observations
          WHERE membership_provider_lineage_id = ${lineageId} AND membership_provider_context_id = ${context.providerContextId}::UUID
          ORDER BY effective_at ASC LIMIT 1`)
      ).rows[0]?.effective_at
  const effectiveAt =
    observation.effectiveAt ??
    new Date(Math.min(initialEffectiveAt?.getTime() ?? Date.now(), observation.expiresAt.getTime()))
  const { rows } = await query<{ id: string }>(
    sql`/* insertGooglePlayVerificationObservation */ INSERT INTO membership_provider_observations (membership_provider_context_id, membership_provider_evidence_record_id, membership_provider_lineage_id, membership_provider_product_id, membership_product_id, provider_revision, provider_order, terminal_at, source_kind, effective_at, expires_at, cancelled_at, expired_at, paused_at, should_auto_renew) VALUES (${context.providerContextId}, ${context.evidenceId}, ${lineageId}, ${mapping.membershipProviderProductId}, ${mapping.membershipProductId}, ${observation.providerRevision}, ${observation.providerOrder}, ${observation.terminalAt}, 'direct', ${effectiveAt}, ${observation.expiresAt}, ${observation.lifecycle === 'revoked' ? observation.terminalAt : null}, ${observation.lifecycle === 'expired' ? observation.terminalAt : null}, ${observation.lifecycle === 'paused' ? (observation.terminalAt ?? effectiveAt) : null}, ${observation.autoRenews}) ON CONFLICT (membership_provider_lineage_id, provider_revision, provider_order) DO NOTHING RETURNING id`,
  )
  if (rows[0]) return rows[0].id
  const { rows: existing } = await query<{ id: string }>(
    sql`/* insertGooglePlayVerificationObservation.existing */ SELECT id FROM membership_provider_observations WHERE membership_provider_lineage_id = ${lineageId} AND provider_revision = ${observation.providerRevision} AND provider_order = ${observation.providerOrder}`,
  )
  if (!existing[0]) throw new Error('Google Play observation was not returned')
  return existing[0].id
}
export async function finalizeVerified(context: Context, query: QueryExecutor): Promise<void> {
  if (
    !(await finalizePendingMembershipVerification(
      query,
      context.verificationId,
      'verified',
      'verified',
    ))
  )
    throw new Error('Google Play verification outcome was already recorded')
}
export async function reject(
  context: Context,
  reason: string,
  query: Awaited<ReturnType<typeof beginTransaction>>,
): Promise<void> {
  if (reason !== 'wrong_account')
    await query(sql`/* rejectGooglePlayVerificationEvidence */
      UPDATE membership_provider_evidence_records SET rejected_at = clock_timestamp(), rejection_reason = ${reason}
      WHERE id = ${context.evidenceId} AND verified_at IS NULL AND rejected_at IS NULL`)
  if (
    !(await finalizePendingMembershipVerification(
      query,
      context.verificationId,
      'rejected',
      reason,
    ))
  )
    throw new Error('Google Play verification outcome was already recorded')
  await query.commit()
}
