import { withPrimaryReads } from '@data-stores/psql'
import { getActorPrivateKeyPem } from '@services/ap-actor-keys'
import { isFederationEnabledForUser } from '@services/users'
import type { BuildActivityInput } from './types.mts'

// Delivery drops a job on a negative result, so replica lag must not make a newly enabled
// preference appear absent. Resolve the actor key in the same primary scope as the opt-in; the
// caller sends HTTP only after this scope returns credentials.
export function getOutboundActivityDeliveryCredentials(
  data: BuildActivityInput,
): Promise<
  { privateKeyPem: string } | { reason: 'federation-disabled' | 'missing-actor-keypair' }
> {
  return withPrimaryReads(async () => {
    if (!(await isFederationEnabledForUser(data.sourceUserId))) {
      return { reason: 'federation-disabled' as const }
    }
    const privateKeyPem = await getActorPrivateKeyPem(data.sourceUserId)
    if (!privateKeyPem) return { reason: 'missing-actor-keypair' as const }
    return { privateKeyPem }
  })
}
