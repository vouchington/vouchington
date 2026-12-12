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

export const enqueueOnTopicDeletedBestEffort = (id: string) =>
  awaitReportedEnqueueAdmission(() => enqueueProcessTopicDeleted({ id }))
