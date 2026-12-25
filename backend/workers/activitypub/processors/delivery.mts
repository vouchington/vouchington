import { wrapHttpForRetry } from '@modules/queue-errors'
import { deliverCurrentActivity } from '@services/activitypub-delivery'
import type { DeliverActivityData } from '@queues/activitypub/enqueues/delivery'

/** Sends one activity, and tells the queue which failures a retry can fix. */
export function deliverActivity(data: DeliverActivityData) {
  return deliverCurrentActivity(data).catch(wrapHttpForRetry)
}
