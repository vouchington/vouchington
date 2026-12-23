import { getActorKeyId } from '@modules/activitypub-uris'
import { wrapHttpForRetry } from '@modules/queue-errors'
import {
  buildActivityJson,
  deliverActivityToInbox,
  getOutboundActivityDeliveryCredentials,
  getPostPublication,
  getPublishablePost,
  recordFollowerServer,
  recordRecipientInbox,
  removeRecipientInbox,
  type BuildActivityInput,
} from '@services/activitypub-delivery'
import { isFediverseServerBlocked } from '@services/fediverse-instances'
import type { DeliverActivityData } from '@queues/activitypub/enqueues/delivery'

/**
 * Delivers one activity to one remote inbox. Everything is checked again here, because the job may
 * have waited for hours: an admin may have blocked the server, the member may have opted out, and
 * the post may have been hidden. A job that no longer applies is dropped, not retried.
 */
export async function deliverActivity(data: DeliverActivityData) {
  if (await isFediverseServerBlocked(new URL(data.inboxUrl).hostname)) {
    return { delivered: false, reason: 'server-blocked' }
  }
  const credentials = await getOutboundActivityDeliveryCredentials(data)
  if ('reason' in credentials) return { delivered: false, reason: credentials.reason }
  const activity = await resolveActivity(data)
  if (!activity) return { delivered: false, reason: 'superseded' }

  if (data.activityType === 'Accept') {
    await recordFollowerServer(data.sourceUserId, data.followActorUri)
  } else if (data.activityType === 'Create') {
    await recordRecipientInbox(data.sourceUserId, data.inboxUrl)
  }
  await deliverActivityToInbox({
    inboxUrl: data.inboxUrl,
    activity: buildActivityJson(activity),
    keyId: getActorKeyId(data.sourceUserId),
    privateKeyPem: credentials.privateKeyPem,
  }).catch(wrapHttpForRetry)
  if (data.activityType === 'Leave') await removeRecipientInbox(data.sourceUserId, data.inboxUrl)

  return { delivered: true }
}

/** Reads the post's current text. Null when a later activity, or none, applies to this server. */
async function resolveActivity(data: DeliverActivityData): Promise<BuildActivityInput | null> {
  if (data.activityType !== 'Create' && data.activityType !== 'Update') return data
  const publication = await getPostPublication(data.postId)
  if (!publication || publication.withdrawn_at) return null
  // A late Create still goes out after an edit: a server ignores an Update of a post it never got.
  if (data.activityType === 'Update' && publication.activity_id !== data.activityId) return null
  const post = await getPublishablePost(data.postId)
  if (post.state !== 'visible') return null
  return { ...data, note: { ...post.note, revisedAt: publication.revised_at } }
}
