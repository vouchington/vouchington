import { listStalledPostPage, settleDeparturePage } from '@services/activitypub-delivery'
import {
  enqueueBulkDistributeActivity,
  type DistributeActivityData,
  type RecoverDistributionsData,
} from '@queues/activitypub/enqueues/publishing'
import type { Page } from './publishing.mts'

/** Restarts what a crash or a lost enqueue left behind; the rows say what is still owed. */
export async function recoverDistributionsPage(
  data: RecoverDistributionsData,
  pageSize: number,
): Promise<Page<RecoverDistributionsData>> {
  const after = data.cursor ?? null
  if (data.source === 'posts') {
    const { rows, hasMore, cursor } = await listStalledPostPage(after, pageSize)
    await enqueueDistributions(
      rows.map(row => ({ kind: 'post', postId: row.post_id, activityId: row.activity_id })),
    )
    return recoveryPage(data, rows.length, hasMore ? cursor : undefined)
  }
  const { checked, waiting, hasMore, cursor } = await settleDeparturePage(after, pageSize)
  await enqueueDistributions(waiting.map(userId => ({ kind: 'farewell', userId })))
  return recoveryPage(data, checked, hasMore ? cursor : undefined)
}

async function enqueueDistributions(inputs: DistributeActivityData[]): Promise<void> {
  if (inputs.length > 0) await enqueueBulkDistributeActivity(inputs)
}

function recoveryPage(
  data: RecoverDistributionsData,
  enqueued: number,
  cursor: string | undefined,
): Page<RecoverDistributionsData> {
  return { result: { enqueued }, ...(cursor ? { next: { ...data, cursor } } : {}) }
}
