import { withPrimaryReads } from '@data-stores/psql'
import { getActorPrivateKeyPem } from '@services/ap-actor-keys'
import { isFederationEnabledForUser } from '@services/users'

type DeliveryCredentials =
  | { privateKeyPem: string }
  | { reason: 'federation-disabled' | 'federation-enabled' | 'missing-actor-keypair' }

/**
 * Delivery drops a job on a negative result, so replica lag must not make a newly enabled
 * preference appear absent. The key is resolved in the same primary scope as the opt-in; the
 * caller sends HTTP only after this scope returns credentials.
 *
 * Everything but the farewell needs the opt-in. The farewell needs its absence: a member who opted
 * in again must not be erased by a job from before.
 */
export function getOutboundActivityDeliveryCredentials(data: {
  sourceUserId: string
  activityType: string
}): Promise<DeliveryCredentials> {
  return withPrimaryReads(async () => {
    const isEnabled = await isFederationEnabledForUser(data.sourceUserId)
    const isFarewell = data.activityType === 'Leave'
    if (!isEnabled && !isFarewell) return { reason: 'federation-disabled' as const }
    if (isEnabled && isFarewell) return { reason: 'federation-enabled' as const }
    const privateKeyPem = await getActorPrivateKeyPem(data.sourceUserId)
    if (!privateKeyPem) return { reason: 'missing-actor-keypair' as const }
    return { privateKeyPem }
  })
}

/** Reads the primary: a farewell enqueued by an opt-out must not see the opt-in it replaced. */
export function isMemberFederated(userId: string): Promise<boolean> {
  return withPrimaryReads(() => isFederationEnabledForUser(userId))
}
