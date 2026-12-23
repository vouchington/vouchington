import { getActorKeyId } from '@modules/activitypub-uris'
import { wrapHttpForRetry } from '@modules/queue-errors'
import {
  buildActivityJson,
  deliverActivityToInbox,
  getOutboundActivityDeliveryCredentials,
} from '@services/activitypub-delivery'
import { isFediverseServerBlocked } from '@services/fediverse-instances'
import type { DeliverActivityData } from '@queues/activitypub/enqueues/delivery'

// Delivers one activity to one remote inbox. Drops the job (does not throw, so it is not retried)
// when the sending user has no actor keypair, since there is nothing to sign with and retrying
// cannot change that. Also re-checks federation-enabled here: toggling the preference off does not
// delete the actor keypair, so a job enqueued before the user disabled federation would otherwise
// still deliver after the toggle, silently violating the opt-in.
// An admin may also have blocked the server since the job was enqueued.
export async function deliverActivity(data: DeliverActivityData) {
  if (await isFediverseServerBlocked(new URL(data.inboxUrl).hostname)) {
    return { delivered: false, reason: 'server-blocked' }
  }
  const eligibility = await getOutboundActivityDeliveryCredentials(data)
  if ('reason' in eligibility) return { delivered: false, reason: eligibility.reason }

  await deliverActivityToInbox({
    inboxUrl: data.inboxUrl,
    activity: buildActivityJson(data),
    keyId: getActorKeyId(data.sourceUserId),
    privateKeyPem: eligibility.privateKeyPem,
  }).catch(wrapHttpForRetry)

  return { delivered: true }
}
