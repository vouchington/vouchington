import { defineBackgroundDomain } from './define-job.mts'

// Reserve independent inbound and outbound delivery capacity so an inbound flood cannot occupy
// outbound slots. The worker baseline sizes only one process.
export const ACTIVITYPUB_DOMAIN = defineBackgroundDomain({
  domain: 'activitypub',
  workerConcurrency: 10,
})

// An inbound Follow's Accept always targets exactly one already-known inbox (the sender's).
export type DeliverActivityData = {
  activityId: string
  activityType: 'Accept'
  sourceUserId: string
  inboxUrl: string
  followActivityId: string
  followActorUri: string
}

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
