import type { ModerationQueueClaim } from './api-responses/moderation-queue-claim'
import type { CommunityAutomodHold } from './community-automod-hold'

/** Present on posts in the pending-post mod-queue responses. */
export interface PendingPostQueueFields {
  claim?: ModerationQueueClaim | null
  escalated_at?: string | null
  automod_hold?: CommunityAutomodHold | null
  /** The version of the post shown, sent back to approve or reject it. */
  review_version?: string
  /** Where a link post points, taken from `post_link_embeds` by the queue. */
  link_url?: string | null
}
