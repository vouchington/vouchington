import {
  ACTIVITYPUB_DELIVER_ACTIVITY_JOB,
  ACTIVITYPUB_PROCESS_DELIVERY_JOB,
} from '@queues/background/enqueues/activitypub-jobs'
import { backgroundHandler } from '@queues/background/enqueues/define-handler'
import { processDeliverActivityJob } from './processors.mts'
import { processDelivery } from './processors/inbox.mts'

export const activitypubHandlers = [
  backgroundHandler(ACTIVITYPUB_DELIVER_ACTIVITY_JOB, processDeliverActivityJob),
  backgroundHandler(ACTIVITYPUB_PROCESS_DELIVERY_JOB, job =>
    processDelivery(job.data, {
      moveToDelayed: timestamp => job.moveToDelayed(timestamp),
      updateData: data => job.updateData(data),
    }),
  ),
]
