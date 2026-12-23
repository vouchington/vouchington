import { getEmbeddedFollow } from './dispatch-targets.mts'
import type { InboundActivity } from './parse-activity.mts'

/** Servers announce a removed account by deleting the actor itself, as an id or an object. */
export function isRemoteAccountDeletion(activity: InboundActivity): boolean {
  if (activity.type !== 'Delete') return false
  const { object } = activity
  const id =
    typeof object === 'object' && object !== null ? (object as { id?: unknown }).id : object
  return id === activity.actor
}

/**
 * The only activities that change anything here. A server with one follower sends us its members'
 * posts, likes and edits as well; those are acknowledged without being verified, queued or stored.
 */
export function isSupportedInboundActivity(activity: InboundActivity): boolean {
  if (activity.type === 'Follow') return true
  if (activity.type === 'Undo') return getEmbeddedFollow(activity.object) !== undefined
  return isRemoteAccountDeletion(activity)
}
