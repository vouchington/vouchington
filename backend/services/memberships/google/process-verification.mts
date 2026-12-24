import { getContext } from './verification-context.mts'
import { createHash } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { enqueueAcknowledgeGooglePlayPurchase } from '@queues/memberships/enqueues'
import { DirectMembershipSourceRejectedError } from '../direct-source-authority.mts'
import { ProviderMembershipSourceConflictError } from '../provider-source.mts'
import { GooglePlayLineageConflictError, resolveGooglePlayTokenLineage } from './lineage.mts'
import { preflightGooglePlayCurrentSubscription } from './process-preflight.mts'
import { fetchGooglePlaySubscription } from './subscription-fetch.mts'
import {
  createConfiguredGooglePlaySubscriptionsV2Client,
  GooglePlaySubscriptionLookupError,
} from './configured-client.mts'
import { terminalizeKnownGooglePlaySource } from './permanent-lookup-loss.mts'
import { verifyGooglePlaySubscription } from './subscription-verifier.mts'
import {
  allocateGooglePlayObservationOrder,
  getMapping,
  getPurchaseToken,
  reject,
  terminalizeGooglePlayConflict,
} from './verification-persistence.mts'
import {
  finalizeVerifiedGooglePlayMembership,
  persistPendingGooglePlaySource,
  persistVerifiedGooglePlayObservation,
} from './verification-finalization.mts'

export class GooglePlayPurchasePendingError extends Error {
  override readonly name: string = 'GooglePlayPurchasePendingError'

  constructor() {
    super('Google Play purchase is pending')
  }
}

/** Worker authority: fetches subscriptionsv2, then persists/projections its normalized source state. */
export async function processGooglePlayMembershipVerification(
  verificationId: string,
): Promise<void> {
  let submittedPurchaseToken: string | null = null
  let providerOrder: number | null = null
  try {
    await using query = await beginTransaction()
    const context = await getContext(verificationId, query)
    if (!context) return
    if (context.evidenceRejectedAt)
      return await reject(context, context.evidenceRejectionReason ?? 'invalid_evidence', query)
    const purchaseToken = getPurchaseToken(context)
    if (!purchaseToken) return await reject(context, 'invalid_evidence', query)
    submittedPurchaseToken = purchaseToken
    // Release locks during provider reads; reload and lock pending state before finalization.
    await query.commit()
    const client = createConfiguredGooglePlaySubscriptionsV2Client()
    providerOrder = await allocateGooglePlayObservationOrder()
    const currentSubscription = await fetchGooglePlaySubscription({
      client,
      applicationId: context.applicationId,
      purchaseToken,
    })
    await using validationQuery = await beginTransaction()
    const validation = await getContext(verificationId, validationQuery)
    if (!validation) return
    const preflight = await preflightGooglePlayCurrentSubscription({
      context: validation,
      purchaseToken,
      subscription: currentSubscription,
      query: validationQuery,
    })
    if (preflight.reasonCode) return await reject(validation, preflight.reasonCode, validationQuery)
    await validationQuery.commit()
    const resolved = await resolveGooglePlayTokenLineage({
      environment: context.environment,
      applicationId: context.applicationId,
      purchaseToken,
      currentSubscription,
    })
    const subscription = resolved.currentSubscription
    await using finalizeQuery = await beginTransaction()
    const fresh = await getContext(verificationId, finalizeQuery)
    if (!fresh) return
    const mapping = await getMapping(fresh, subscription, finalizeQuery)
    if (!mapping) return await reject(fresh, 'wrong_product', finalizeQuery)
    const result = verifyGooglePlaySubscription({
      subscription,
      purchaseToken,
      applicationId: fresh.applicationId,
      environment: fresh.environment,
      expectedProduct: {
        ...mapping,
        expectedObfuscatedAccountId: createHash('sha256').update(fresh.userId).digest('hex'),
      },
    })
    if (!result.accepted) {
      if (result.bindablePending) {
        await persistPendingGooglePlaySource(fresh, resolved, finalizeQuery)
        await finalizeQuery.commit()
        throw new GooglePlayPurchasePendingError()
      }
      return await reject(fresh, result.reasonCode, finalizeQuery)
    }
    const verified = await persistVerifiedGooglePlayObservation(
      fresh,
      resolved,
      mapping,
      result.observation,
      providerOrder,
      finalizeQuery,
    )
    const finalized = await finalizeVerifiedGooglePlayMembership({
      context: fresh,
      mapping,
      purchaseToken,
      acknowledgementPending: result.acknowledgementPending,
      lineageId: verified.lineageId,
      observationId: verified.observationId,
      query: finalizeQuery,
    })
    if (finalized.acknowledgementId)
      // oxlint-disable-next-line no-mistakes/postgres-no-external-call-while-holding-client -- false positive: finalizeVerifiedGooglePlayMembership committed finalizeQuery before returning (jongleberry/no-mistakes#8965)
      await enqueueAcknowledgeGooglePlayPurchase({ acknowledgementId: finalized.acknowledgementId })
  } catch (err) {
    if (
      err instanceof GooglePlaySubscriptionLookupError &&
      err.invalidPurchaseToken &&
      submittedPurchaseToken !== null &&
      err.purchaseTokenDigest === createHash('sha256').update(submittedPurchaseToken).digest('hex')
    ) {
      if (
        err.status === 404 ||
        err.status === 410 ||
        (err.status === 400 && err.reason === 'subscriptionExpired')
      ) {
        if (
          providerOrder !== null &&
          (await terminalizeKnownGooglePlaySource({
            verificationId,
            purchaseTokenDigest: err.purchaseTokenDigest,
            providerOrder,
          }))
        )
          return
      }
      await using query = await beginTransaction()
      const context = await getContext(verificationId, query)
      if (context) await reject(context, 'invalid_evidence', query)
      return
    }
    if (err instanceof DirectMembershipSourceRejectedError) {
      await terminalizeGooglePlayConflict(verificationId, 'competing_direct_source')
      return
    }
    if (
      err instanceof GooglePlayLineageConflictError ||
      err instanceof ProviderMembershipSourceConflictError
    ) {
      await terminalizeGooglePlayConflict(verificationId, 'wrong_account')
      return
    }
    throw err
  }
}
