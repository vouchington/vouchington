import { boundRateLimitDeferral } from '@vouchington/queue-errors'
import type { Job } from 'glide-mq'
import type { DeliverActivityData } from '@queues/background/enqueues/activitypub-domain'
import { deliverActivity } from './processors/delivery.mts'

export async function processDeliverActivityJob(
  job: Pick<Job<DeliverActivityData>, 'data' | 'timestamp' | 'moveToDelayed'>,
): Promise<unknown> {
  return boundRateLimitDeferral(job, async () => deliverActivity(job.data))
}
