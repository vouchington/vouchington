import {
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB,
  ACTIVITYPUB_PROCESS_DELIVERY_JOB,
  ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB,
  ACTIVITYPUB_SYNC_POST_JOB,
} from '@queues/background/enqueues/activitypub-jobs'
import { backgroundHandler } from '@queues/background/enqueues/define-handler'
import {
  processDeliverActivityJob,
  processDistributeActivityJob,
  processRecoverDistributionsJob,
} from './processors.mts'
import { syncPost } from './processors/publishing.mts'
import { processDelivery } from './processors/inbox.mts'

export const activitypubHandlers = [
  backgroundHandler(ACTIVITYPUB_SYNC_POST_JOB, job => syncPost(job.data.postId)),
  backgroundHandler(ACTIVITYPUB_DISTRIBUTE_ACTIVITY_JOB, processDistributeActivityJob),
  backgroundHandler(ACTIVITYPUB_RECOVER_DISTRIBUTIONS_JOB, processRecoverDistributionsJob),
  backgroundHandler(ACTIVITYPUB_DELIVER_ACTIVITY_JOB, processDeliverActivityJob),
  backgroundHandler(ACTIVITYPUB_PROCESS_DELIVERY_JOB, job =>
    processDelivery(job.data, {
      moveToDelayed: timestamp => job.moveToDelayed(timestamp),
      updateData: data => job.updateData(data),
    }),
  ),
]
