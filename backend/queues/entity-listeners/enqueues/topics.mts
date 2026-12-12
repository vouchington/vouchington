import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import type { CreateTopicUpdates } from '../types.mts'
import {
  enqueueProcessTopicCreated,
  enqueueProcessTopicDeleted,
  enqueueProcessTopicUpdated,
} from './enqueue-jobs.mts'

export const enqueueOnTopicCreated = (
  id: string,
  updates: CreateTopicUpdates,
  priority?: number,
) => {
  return enqueueProcessTopicCreated({ id, updates }, priority)
}
export const enqueueOnTopicUpdated = (id: string, updated_by_id?: string, priority?: number) => {
  return enqueueProcessTopicUpdated({ id, updated_by_id }, priority)
}

// Accepted loss (docs/requirements/platform/JOB-REPLAYABILITY.md): nothing replays a lost or
// terminally failed topic-deleted job, because entity reconciliation selects only live topics.
// The deleted topic's cached entries then stay stale until their one-hour TTL expires.
export const enqueueOnTopicDeletedBestEffort = (id: string) =>
  awaitReportedEnqueueAdmission(() => enqueueProcessTopicDeleted({ id }))
