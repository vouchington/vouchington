import { defineBackgroundJob } from './define-job.mts'
import {
  NOTIFICATIONS_DOMAIN,
  type SyncMediaDeliveryRegistryImageData,
} from './notifications-domain.mts'
import { RETRY, TASK } from './notifications-job-options.mts'

export const NOTIFICATIONS_SYNC_MEDIA_REGISTRY_IMAGE_JOB =
  defineBackgroundJob<SyncMediaDeliveryRegistryImageData>(NOTIFICATIONS_DOMAIN, {
    name: 'processSyncMediaDeliveryRegistryImage',
    ...TASK,
    ...RETRY,
  })
