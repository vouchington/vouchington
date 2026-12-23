import { getActorKeyId } from '@modules/activitypub-uris'
import { getActorPrivateKeyPem } from '@services/ap-actor-keys'
import type { RemoteActorLookupSigner } from '@services/remote-actors'
import { getEmbeddedFollow, resolveFederatedTargetUserId } from './dispatch-targets.mts'
import type { InboundActivity } from './parse-activity.mts'

/**
 * Looks a sender up as the local account it is following or unfollowing. The sender already named
 * that account, so signing as it reveals nothing new. An account that has opted out signs nothing.
 */
export async function getLookupSigner(
  activity: InboundActivity,
): Promise<RemoteActorLookupSigner | undefined> {
  const target =
    activity.type === 'Undo' ? getEmbeddedFollow(activity.object)?.object : activity.object
  const userId = await resolveFederatedTargetUserId(target)
  if (!userId) return undefined
  const privateKeyPem = await getActorPrivateKeyPem(userId)
  return privateKeyPem ? { keyId: getActorKeyId(userId), privateKeyPem } : undefined
}
