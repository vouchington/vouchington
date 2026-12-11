import { defineBackgroundJob } from './define-job.mts'
import { NOTIFICATIONS_DOMAIN, type PostProofExpiryData } from './notifications-domain.mts'
import { DISPATCH, RETRY } from './notifications-job-options.mts'

export const NOTIFICATIONS_POST_PROOF_EXPIRY_JOB = defineBackgroundJob<PostProofExpiryData>(
  NOTIFICATIONS_DOMAIN,
  {
    name: 'processPostProofExpiry',
    ...DISPATCH,
    ...RETRY,
    ordering: { key: 'notifications:post-proof-expiry' },
  },
)
