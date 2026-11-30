import { beginTransaction, read, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { recordMembershipEntitlementEffects } from '../services/memberships/entitlement-effects.mts'
import { withTestOwnedPostgresWait } from './postgres-client-lock-observer.mts'
import { getTestPostgresBackendProcessId } from './postgres-lock-wait.mts'

export type TestMembershipEntitlementEffect = {
  id: string
  membership_change_id: string
  user_id: string
  delivered_at: Date | null
  delivery_claim_token: string | null
  delivery_claimed_at: Date | null
}

export async function getTestMembershipEntitlementEffects(
  membershipChangeId: string,
): Promise<TestMembershipEntitlementEffect[]> {
  const { rows } = await read(sql`/* getTestMembershipEntitlementEffects */
    SELECT id, membership_change_id, user_id, delivered_at, delivery_claim_token, delivery_claimed_at
    FROM membership_entitlement_effects
    WHERE membership_change_id = ${membershipChangeId}`)
  return rows as TestMembershipEntitlementEffect[]
}

export async function getTestMembershipEntitlementEffectsForGrant(
  membershipGrantId: string,
): Promise<TestMembershipEntitlementEffect[]> {
  const { rows } = await read(sql`/* getTestMembershipEntitlementEffectsForGrant */
    SELECT effect.id, effect.membership_change_id, effect.user_id, effect.delivered_at,
      effect.delivery_claim_token, effect.delivery_claimed_at
    FROM membership_entitlement_effects effect
    INNER JOIN membership_changes change ON change.id = effect.membership_change_id
    WHERE change.membership_grant_id = ${membershipGrantId}`)
  return rows as TestMembershipEntitlementEffect[]
}

export async function ageTestMembershipEntitlementEffectClaim(effectId: string): Promise<void> {
  await write(sql`/* ageTestMembershipEntitlementEffectClaim */
    UPDATE membership_entitlement_effects
    SET delivery_claimed_at = CURRENT_TIMESTAMP - INTERVAL '6 minutes'
    WHERE id = ${effectId}`)
}

export async function claimTestMembershipEntitlementEffect(
  effectId: string,
  query: QueryExecutor = write,
): Promise<{
  id: string
  userId: string
  deliveryClaimToken: string
}> {
  const deliveryClaimToken = crypto.randomUUID()
  const { rows } = await query(sql`/* claimTestMembershipEntitlementEffect */
    UPDATE membership_entitlement_effects
    SET delivery_claim_token = ${deliveryClaimToken},
        delivery_claimed_at = CURRENT_TIMESTAMP
    WHERE id = ${effectId}
      AND delivered_at IS NULL
    RETURNING id, user_id`)
  const effect = rows[0] as { id: string; user_id: string } | undefined
  if (!effect) throw new Error(`Expected pending membership entitlement effect ${effectId}`)
  return { id: effect.id, userId: effect.user_id, deliveryClaimToken }
}

/**
 * Seeds a fresh lease on the effect in one write, even when a concurrent claimant on a shared DB
 * already claimed or delivered the fixture, so tests start from a known leased state.
 */
export async function seedTestMembershipEntitlementEffectLease(effectId: string): Promise<{
  id: string
  userId: string
  deliveryClaimToken: string
}> {
  const deliveryClaimToken = crypto.randomUUID()
  const { rows } = await write(sql`/* seedTestMembershipEntitlementEffectLease */
    UPDATE membership_entitlement_effects
    SET delivered_at = NULL,
        delivery_claim_token = ${deliveryClaimToken},
        delivery_claimed_at = CURRENT_TIMESTAMP
    WHERE id = ${effectId}
    RETURNING id, user_id`)
  const effect = rows[0] as { id: string; user_id: string } | undefined
  if (!effect) throw new Error(`Expected membership entitlement effect ${effectId}`)
  return { id: effect.id, userId: effect.user_id, deliveryClaimToken }
}

export async function raceMembershipEntitlementEffectLeaseForTest<T>(
  userId: string,
  claim: () => Promise<T>,
) {
  const membershipChangeId = crypto.randomUUID()
  await using setup = await beginTransaction()
  await recordMembershipEntitlementEffects([{ membershipChangeId, userId }], setup)
  // Backdate only the ID before publishing the fixture so a one-row global claim selects it
  // ahead of ordinary pending effects in the shared database.
  const {
    rows: [effect],
  } = await setup<{ id: string }>(sql`/* backdateMembershipEntitlementEffectRaceFixture */
    UPDATE membership_entitlement_effects
    SET id = uuidv7(INTERVAL '-50 years')
    WHERE membership_change_id = ${membershipChangeId}
    RETURNING id`)
  if (!effect) throw new Error('Expected entitlement effect for claim race')
  await setup.commit()

  await using holder = await beginTransaction()
  const lease = await claimTestMembershipEntitlementEffect(effect.id, holder)
  const result = await withTestOwnedPostgresWait(
    {
      holderProcessId: await getTestPostgresBackendProcessId(holder),
      pool: 'write',
      lock: { kind: 'transaction' },
      queryMarker: 'claimPendingMembershipEntitlementEffects',
      releaseHolder: () => holder[Symbol.asyncDispose](),
    },
    async waitForLock => {
      const pending = claim()
      await waitForLock(pending)
      await holder.commit()
      return pending
    },
  )
  return { result, lease, effects: await getTestMembershipEntitlementEffects(membershipChangeId) }
}
