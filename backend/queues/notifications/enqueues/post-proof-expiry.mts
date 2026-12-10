import { NOTIFICATIONS_POST_PROOF_EXPIRY_JOB } from '@queues/background/enqueues/post-proof-expiry-job'
import type { PostProofExpiryData } from '@queues/background/enqueues/notifications-domain'
import { createBackgroundEnqueue } from '@queues/background/enqueues'

const enqueuePostProofExpiryJob = createBackgroundEnqueue(NOTIFICATIONS_POST_PROOF_EXPIRY_JOB)
export function enqueuePostProofExpiry(data: PostProofExpiryData = {}) {
  return enqueuePostProofExpiryJob(data)
}
