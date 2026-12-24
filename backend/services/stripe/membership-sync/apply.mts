import { beginTransaction } from '@data-stores/psql'
import { getStripeSubscription } from '@modules/stripe/subscriptions'
import { DuplicateStripeMembershipEventError } from '@services/memberships'
import { syncOrCreateStripeMembershipInTransaction } from './sync-or-create.mts'

export async function applyStripeMembership(
  options: Parameters<typeof syncOrCreateStripeMembershipInTransaction>[0],
): Promise<void> {
  const unreadSubscriptionId = await applyStripeMembershipInNewTransaction(options)
  if (!unreadSubscriptionId) return
  const keptSubscription = await getStripeSubscription(unreadSubscriptionId)
  if (await applyStripeMembershipInNewTransaction({ ...options, keptSubscription }))
    throw new Error(`Stripe subscription ${options.subscriptionId} raced a membership change`)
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
