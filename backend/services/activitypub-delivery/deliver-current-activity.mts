import { getActorKeyId } from '@modules/activitypub-uris'
import { isFediverseServerBlocked } from '@services/fediverse-instances'
import { buildActivityJson } from './build-activity.mts'
import { deliverActivityToInbox, DeliverySigningError } from './deliver-activity.mts'
import { getOutboundActivityDeliveryCredentials } from './eligibility.mts'
import { getPostPublication } from './post-publications.mts'
import { getPublishablePost } from './publishable-post.mts'
import {
  recordFollowerServer,
  recordRecipientInbox,
  removeRecipientInbox,
} from './recipient-inboxes.mts'
import type { ActivityDelivery, BuildActivityInput } from './types.mts'
import { logger } from '@ts-shared/utils/logger'

export const POST_UNDER_REVIEW = 'post-under-review'

/**
 * Delivers one activity to one remote inbox. Everything is checked again here, because the job may
 * have waited for hours: an admin may have blocked the server, the member may have opted out, and
 * the post may have been hidden. A job that no longer applies is dropped, not retried. One whose post
 * waits for review still applies, so the caller keeps it: nothing else would send it later. Throws when
 * the server fails, except for a goodbye, which the hourly recovery sends again.
 */
export async function deliverCurrentActivity(
  data: ActivityDelivery,
): Promise<{ delivered: boolean; reason?: string }> {
  if (await isFediverseServerBlocked(new URL(data.inboxUrl).hostname)) {
    return { delivered: false, reason: 'server-blocked' }
  }
  const credentials = await getOutboundActivityDeliveryCredentials(data)
  if ('reason' in credentials) return { delivered: false, reason: credentials.reason }
  // Recorded before the post is read: a deletion after that read then finds this server.
  if (data.activityType === 'Accept') {
    await recordFollowerServer(data.sourceUserId, data.followActorUri)
  } else if (data.activityType === 'Create') {
    await recordRecipientInbox(data.sourceUserId, data.inboxUrl)
  }
  const activity = await resolveActivity(data)
  if (typeof activity === 'string') return { delivered: false, reason: activity }

  const activityJson = buildActivityJson(activity)
  try {
    await deliverActivityToInbox({
      inboxUrl: data.inboxUrl,
      activity: activityJson,
      keyId: getActorKeyId(data.sourceUserId),
      privateKeyPem: credentials.privateKeyPem,
    })
  } catch (err) {
    if (data.activityType !== 'Leave' || err instanceof DeliverySigningError) throw err
    logFailedGoodbye(data.inboxUrl, err)
    return { delivered: false, reason: 'server-failed' }
  }
  if (data.activityType === 'Leave') await removeRecipientInbox(data.sourceUserId, data.inboxUrl)

  return { delivered: true }
}

/** Not an error to act on: the server stays recorded, and the hourly recovery says goodbye again. */
function logFailedGoodbye(inboxUrl: string, err: unknown): void {
  const { status, name } = err as { status?: number; name?: string }
  logger.info('ActivityPub goodbye delivery failed', {
    event: 'activitypub_goodbye_failed',
    host: new URL(inboxUrl).host,
    failure: status ?? name,
  })
}

/**
 * Reads the post's current text. `superseded` means a later activity, or none, applies to this
 * server.
 */
async function resolveActivity(
  data: ActivityDelivery,
): Promise<BuildActivityInput | 'superseded' | typeof POST_UNDER_REVIEW> {
  if (data.activityType !== 'Create' && data.activityType !== 'Update') return data
  const publication = await getPostPublication(data.postId)
  if (!publication || publication.withdrawn_at) return 'superseded'
  // A late Create still goes out after an edit: a server ignores an Update of a post it never got.
  if (data.activityType === 'Update' && publication.activity_id !== data.activityId)
    return 'superseded'
  const post = await getPublishablePost(data.postId)
  if (post.state === 'held') return POST_UNDER_REVIEW
  if (post.state === 'gone' || !post.isSinceOptIn) return 'superseded'
  return { ...data, note: { ...post.note, revisedAt: publication.revised_at } }
}
