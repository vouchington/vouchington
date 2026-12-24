import { beginTransaction } from '@data-stores/psql'
import { getStripeSubscription } from '@modules/stripe/subscriptions'
import { DuplicateStripeMembershipEventError } from '@services/memberships'
import type { KeptStripeSubscription } from './duplicate-checkout.mts'
import { syncOrCreateStripeMembershipInTransaction } from './sync-or-create.mts'

export async function applyStripeMembership(
  options: Parameters<typeof syncOrCreateStripeMembershipInTransaction>[0],
): Promise<void> {
  const unreadSubscriptionId = await applyStripeMembershipInNewTransaction(options)
  if (!unreadSubscriptionId) return
  const keptSubscription = await readKeptStripeSubscription(unreadSubscriptionId)
  if (await applyStripeMembershipInNewTransaction({ ...options, keptSubscription }))
    throw new Error(`Stripe subscription ${options.subscriptionId} raced a membership change`)
}

/** A subscription Stripe does not know cannot bill, and must not block the one being applied. */
async function readKeptStripeSubscription(subscriptionId: string): Promise<KeptStripeSubscription> {
  try {
    return await getStripeSubscription(subscriptionId)
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'resource_missing')
      return { id: subscriptionId, status: 'incomplete_expired' }
    throw err
  }
}

/** Rolls back, having written nothing, when it returns a subscription id to read from Stripe. */
async function applyStripeMembershipInNewTransaction(
  options: Parameters<typeof syncOrCreateStripeMembershipInTransaction>[0],
): Promise<string | void> {
  try {
    await using transaction = await beginTransaction()
    const unreadSubscriptionId = await syncOrCreateStripeMembershipInTransaction(
      options,
      transaction,
    )
    if (unreadSubscriptionId) return unreadSubscriptionId
    await transaction.commit()
  } catch (err) {
    if (!(err instanceof DuplicateStripeMembershipEventError)) throw err
  }
}
