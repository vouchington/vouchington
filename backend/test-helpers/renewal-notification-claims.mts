import type { RenewalBusinessTime } from '../services/memberships/renewal-business-time.mts'
import {
  claimRenewalPriceIncreaseNotification,
  prepareRenewalPriceIncreaseNotifications,
} from '../services/memberships/renewal-check.mts'

export async function prepareRenewalPriceIncreaseNotification(
  membershipId: string,
  userId: string,
  membershipProviderObservationId: string,
  time?: RenewalBusinessTime,
): Promise<string | null> {
  const generations = await prepareRenewalPriceIncreaseNotifications(
    [
      {
        membership_id: membershipId,
        user_id: userId,
        membership_provider_observation_id: membershipProviderObservationId,
      },
    ],
    time,
  )
  return generations.get(membershipId) ?? null
}

export async function claimTestRenewalPriceIncreaseNotification(
  membershipId: string,
  userId: string,
  membershipProviderObservationId: string,
  time?: RenewalBusinessTime,
) {
  const generation = await prepareRenewalPriceIncreaseNotification(
    membershipId,
    userId,
    membershipProviderObservationId,
    time,
  )
  return generation
    ? claimRenewalPriceIncreaseNotification(
        membershipId,
        userId,
        membershipProviderObservationId,
        generation,
        time,
      )
    : null
}
