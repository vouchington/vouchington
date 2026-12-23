import { defineBackgroundDomain } from './define-job.mts'

// Reserve independent inbound and outbound delivery capacity so an inbound flood cannot occupy
// outbound slots. The worker baseline sizes only one process.
export const ACTIVITYPUB_DOMAIN = defineBackgroundDomain({
  domain: 'activitypub',
  workerConcurrency: 10,
})

type Delivery<Type extends string> = Type extends string
  ? {
      activityId: string
      activityType: Type
      sourceUserId: string
      inboxUrl: string
    }
  : never

/** One activity for one inbox. Post text is read when the job runs, never carried here. */
export type DeliverActivityData =
  | (Delivery<'Accept'> & { followActivityId: string; followActorUri: string })
  | (Delivery<'Create' | 'Update'> & { postId: string })
  | (Delivery<'Delete'> & { postId: string })
  | Delivery<'Leave'>

export type SyncPostData = { postId: string }

/**
 * Fans one activity out, a page of servers per job. `farewell` tells them a member left. `return`
 * pages through the posts of a member who came back, to withdraw what was removed meanwhile.
 */
export type DistributeActivityData = { cursor?: string; page?: number } & (
  | { kind: 'post'; postId: string; activityId: string }
  | { kind: 'farewell'; userId: string }
  | { kind: 'return'; userId: string; returnId: string }
)

export type RecoverDistributionsData = { source: 'posts' | 'departures'; cursor?: string }

export type ActivityPubInboxDeliveryJob = {
  requestMethod: string
  requestTarget: string
  expectedHost: string
  signatureHeader: string
  digestHeader: string
  dateHeader: string
  contentTypeHeader?: string
  rawBodyBase64: string
  senderHostname: string
  requestDigest: string
  receivedAt: string
  verifiedRemoteActorId?: string
  senderAllowed?: true
}
