import {
  listDepartedMembers,
  listStalledPostPublications,
  removeRecipientInboxBatch,
  settleDepartures,
  type DepartedMember,
} from '@services/activitypub-delivery'
import {
  enqueueBulkDistributeActivity,
  type DistributeActivityData,
  type RecoverDistributionsData,
} from '@queues/activitypub/enqueues/publishing'
import { takePage, type Page } from './publishing.mts'

/** Restarts what a crash or a lost enqueue left behind; the rows say what is still owed. */
export async function recoverDistributionsPage(
  data: RecoverDistributionsData,
  pageSize: number,
): Promise<Page<RecoverDistributionsData>> {
  const after = data.cursor ?? null
  if (data.source === 'posts') {
    const { rows, hasMore } = takePage(
      await listStalledPostPublications(after, pageSize + 1),
      pageSize,
    )
    await enqueueDistributions(
      rows.map(row => ({ kind: 'post', postId: row.post_id, activityId: row.activity_id })),
    )
    return recoveryPage(data, rows.length, hasMore ? rows.at(-1)?.post_id : undefined)
  }
  const { rows, hasMore } = takePage(await listDepartedMembers(after, pageSize + 1), pageSize)
  const { settled, expired, waiting } = groupDeparted(rows)
  if (settled.length > 0) await settleDepartures(settled)
  // Capped per page: the next hourly run removes what is left.
  if (expired.length > 0) await giveUpOnServers(expired, pageSize)
  await enqueueDistributions(waiting.map(userId => ({ kind: 'farewell', userId })))
  return recoveryPage(data, rows.length, hasMore ? rows.at(-1)?.id : undefined)
}

/** These rows are the only record of who may still hold the posts, so removing them leaves a trace. */
async function giveUpOnServers(userIds: string[], limit: number): Promise<void> {
  const removed = await removeRecipientInboxBatch(userIds, limit)
  if (removed > 0) {
    console.info(JSON.stringify({ event: 'activitypub_departure_deliveries_abandoned', removed }))
  }
}

function groupDeparted(members: DepartedMember[]) {
  const withServers = members.filter(member => member.has_servers)
  const ids = (group: DepartedMember[]) => group.map(member => member.id)
  return {
    settled: ids(members.filter(member => !member.has_servers)),
    expired: ids(withServers.filter(member => member.is_expired)),
    waiting: ids(withServers.filter(member => !member.is_expired)),
  }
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
