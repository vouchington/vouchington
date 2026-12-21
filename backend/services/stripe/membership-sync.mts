import type Stripe from 'stripe'
import {
  DuplicateStripeMembershipEventError,
  getMembershipByStripeSubscriptionId,
  getRetainedDirectMembershipSourceByStripeIdentity,
  getStripePurchaseIntentOwner,
} from '@services/memberships'
import { getStripeCustomer } from '@modules/stripe/customers'
import { getStripeSubscription } from '@modules/stripe/subscriptions'
import { beginTransaction } from '@data-stores/psql'
import {
  DEFAULT_STRIPE_MEMBERSHIP_APPLICATION_CONTEXT,
  type StripeMembershipApplicationContext,
} from '@services/memberships/create-types'
import {
  getLockedStripeMembershipSource,
  type StripeMembershipSourceRoute,
} from './membership-sync/locked-source.mts'
import { reconcileLockedStripeMembershipSource } from './membership-sync/reconcile-source.mts'
import { recoverConcurrentStripeMembershipSource } from './membership-sync/concurrent-source-recovery.mts'
import { syncOrCreateStripeMembershipInTransaction } from './membership-sync/sync-or-create.mts'
import { getStripeMembershipSourceIdentity } from './membership-sync/source-identity.mts'
import { getStripeObjectId } from '@vouchington/stripe'
import { getStripeSubscriptionMembershipValues } from './membership-sync/subscription-values.mts'
import { recordStripeMembershipProviderFacts } from './membership-provider-facts.mts'
import { MissingStripeMembershipFactContextError } from './membership-provider-facts/context.mts'
export { syncMembershipFromStripeSubscription } from './membership-sync/sync-existing.mts'

export async function ensureMembershipFromStripeSubscription(
  eventId: string,
  subscriptionId: string,
  customerId: string,
  applicationContext: StripeMembershipApplicationContext = DEFAULT_STRIPE_MEMBERSHIP_APPLICATION_CONTEXT,
  activationOnly = false,
): Promise<void> {
  const subscriptionPromise = getStripeSubscription(subscriptionId).then(subscription => ({
    subscription,
    observedAt: new Date(),
  }))
  const [customer, subscriptionResult] = await Promise.all([
    getStripeCustomer(customerId),
    subscriptionPromise,
  ])
  const { subscription, observedAt } = subscriptionResult

  if ('deleted' in customer && customer.deleted) {
    throw new Error(`Stripe customer ${customerId} was deleted`)
  }
  const subscriptionCustomerId = getStripeObjectId(subscription.customer)
  if (subscriptionCustomerId && subscriptionCustomerId !== customerId)
    throw new Error(
      `Stripe subscription ${subscriptionId} customer does not match the event customer`,
    )

  const priceId = subscription.items.data[0]?.price?.id
  const purchaseIntentId = subscription.metadata?.membership_purchase_intent_id
  const intentOwner =
    purchaseIntentId && priceId
      ? await getStripePurchaseIntentOwner({
          purchaseIntentId,
          environment: subscription.livemode ? 'production' : 'test',
          providerProductId: priceId,
        })
      : null
  if (purchaseIntentId && !intentOwner)
    throw new Error(`Stripe subscription ${subscriptionId} has an invalid purchase intent`)
  const userId = intentOwner ?? customer.metadata?.userId
  if (!userId) {
    throw new Error(`Stripe customer ${customerId} is missing metadata.userId`)
  }

  const sourceIdentity = getStripeMembershipSourceIdentity(
    subscriptionId,
    subscription.livemode,
    applicationContext,
  )
  const values = await getStripeSubscriptionMembershipValues(subscription, sourceIdentity)

  const existingMembership = await getMembershipByStripeSubscriptionId(sourceIdentity)
  const retainedSource = existingMembership
    ? null
    : await getRetainedDirectMembershipSourceByStripeIdentity(sourceIdentity)
  const factMembershipId = existingMembership?.id ?? retainedSource?.membershipId
  try {
    if (factMembershipId) {
      if (activationOnly) return
      try {
        let route: StripeMembershipSourceRoute | undefined
        await recordStripeMembershipProviderFacts({
          stripeEventId: eventId,
          membershipId: factMembershipId,
          subscription,
          observedAt,
          onLockedSource: async query => {
            route = await getLockedStripeMembershipSource(sourceIdentity, query)
          },
          onAcceptedObservation: async (query, lifecycleAt, evidenceId, snapshot) => {
            if (!route) throw new Error('Stripe membership route was not locked')
            await reconcileLockedStripeMembershipSource(
              eventId,
              sourceIdentity,
              values,
              query,
              lifecycleAt,
              route,
              evidenceId,
              snapshot,
            )
          },
        })
        return
      } catch (err) {
        if (!(err instanceof MissingStripeMembershipFactContextError)) throw err
      }
    }
    await applyStripeMembership({
      activationOnly,
      eventId,
      userId,
      subscriptionId,
      customerId,
      sourceIdentity,
      values,
      subscription,
      observedAt,
    })
  } catch (err) {
    if (err instanceof DuplicateStripeMembershipEventError) return
    if (
      await recoverConcurrentStripeMembershipSource(err, {
        eventId,
        subscriptionId,
        sourceIdentity,
        applicationContext,
      })
    )
      return
    throw err
  }
}

export async function confirmMembershipCheckout(
  currentUserId: string,
  session: Stripe.Checkout.Session,
): Promise<boolean> {
  const { customer, subscription } = session
  const purchaseIntentId = session.metadata?.membership_purchase_intent_id
  if (
    session.mode !== 'subscription' ||
    !customer ||
    typeof customer === 'string' ||
    customer.deleted ||
    customer.metadata.userId !== currentUserId ||
    !purchaseIntentId ||
    !subscription ||
    typeof subscription === 'string' ||
    subscription.metadata.membership_purchase_intent_id !== purchaseIntentId ||
    subscription.livemode !== session.livemode ||
    getStripeObjectId(subscription.customer) !== customer.id
  )
    return false
  const priceId = subscription.items.data[0]?.price.id
  if (!priceId) return false
  const observedAt = new Date()
  const owner = await getStripePurchaseIntentOwner({
    purchaseIntentId,
    checkoutId: session.id,
    environment: session.livemode ? 'production' : 'test',
    providerProductId: priceId,
  })
  if (owner !== currentUserId) return false
  if (session.payment_status !== 'paid' || subscription.status !== 'active') return true
  const sourceIdentity = getStripeMembershipSourceIdentity(subscription.id, session.livemode)
  const values = await getStripeSubscriptionMembershipValues(subscription, sourceIdentity)
  await applyStripeMembership({
    activationOnly: true,
    checkoutReturn: true,
    eventId: session.id,
    userId: currentUserId,
    subscriptionId: subscription.id,
    customerId: customer.id,
    sourceIdentity,
    values,
    subscription,
    observedAt,
  })
  return true
}

async function applyStripeMembership(
  options: Parameters<typeof syncOrCreateStripeMembershipInTransaction>[0],
): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await syncOrCreateStripeMembershipInTransaction(options, transaction)
    await transaction.commit()
  } catch (err) {
    if (!(err instanceof DuplicateStripeMembershipEventError)) throw err
  }
}
