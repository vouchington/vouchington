import { retrieveCheckoutSession } from '@modules/stripe/checkout'
import { confirmIdentityCheckout } from '@services/identity-verification'
import { getMembershipOverview } from '@services/memberships'
import { confirmMembershipCheckout } from '@services/stripe/membership-sync'

export async function confirmCheckout(
  currentUserId: string,
  flow: 'membership' | 'identity',
  sessionId: string,
) {
  const session = await retrieveCheckoutSession(sessionId)
  if (session?.id !== sessionId) return { pending: false }
  const owned =
    flow === 'membership'
      ? await confirmMembershipCheckout(currentUserId, session)
      : await confirmIdentityCheckout(currentUserId, session)
  if (owned && flow === 'membership' && session.payment_status === 'paid') {
    const overview = await getMembershipOverview(currentUserId, { afterCheckout: true })
    return { pending: false, overview }
  }
  return { pending: owned && session.payment_status === 'unpaid' }
}
