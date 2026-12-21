import { retrieveCheckoutSession } from '@modules/stripe/checkout'
import { confirmIdentityCheckout } from '@services/identity-verification'
import { confirmMembershipCheckout } from '@services/stripe/membership-sync'

export async function confirmCheckout(
  currentUserId: string,
  flow: 'membership' | 'identity',
  sessionId: string,
): Promise<{ pending: boolean }> {
  const session = await retrieveCheckoutSession(sessionId)
  if (session?.id !== sessionId) return { pending: false }
  const owned =
    flow === 'membership'
      ? await confirmMembershipCheckout(currentUserId, session)
      : await confirmIdentityCheckout(currentUserId, session)
  return { pending: owned && session.payment_status === 'unpaid' }
}
