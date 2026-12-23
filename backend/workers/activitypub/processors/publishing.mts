import {
  getPostActivityType,
  getPostPublication,
  isMemberFederated,
  listDepartedMembers,
  listRecipientInboxPage,
  listStalledPostPublications,
  markPostPublicationDistributed,
  removeRecipientInboxBatch,
  syncPostPublication,
  type DepartedMember,
  type PostActivityType,
} from '@services/activitypub-delivery'
import { endRemoteFollowsOfMember } from '@services/ap-inbox-activities/end-member-follows'
import { listRemoteFollowerInboxPage } from '@services/remote-actors'
import {
  enqueueBulkDeliverFarewells,
  enqueueBulkDeliverPublishedActivity,
  enqueueBulkDistributeActivity,
  type DistributeActivityData,
  type RecoverDistributionsData,
} from '@queues/activitypub/enqueues/publishing'

type Page<TData> = { result: { enqueued: number }; next?: TData }

/** Works out whether other servers must hear about a post, and starts telling them. */
export async function syncPost(postId: string) {
  const publication = await syncPostPublication(postId)
  if (!publication) return { activity: null }
  await enqueueBulkDistributeActivity([
    { kind: 'post', postId, activityId: publication.activity_id },
  ])
  return { activity: getPostActivityType(publication) }
}

export function distributeActivityPage(
  data: DistributeActivityData,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  return data.kind === 'post'
    ? distributePostPage(data, pageSize)
    : distributeFarewellPage(data, pageSize)
}

// A new post goes to the servers of current followers. An edit or a deletion goes to every server
// that was ever sent something, because a copy outlives the follow.
async function distributePostPage(
  data: Extract<DistributeActivityData, { kind: 'post' }>,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  const publication = await getPostPublication(data.postId)
  // A newer activity replaced this one and has its own distribution.
  if (publication?.activity_id !== data.activityId) return { result: { enqueued: 0 } }
  const activityType = getPostActivityType(publication)
  const { rows, hasMore } = takePage(
    await listPostAudience(publication.user_id, activityType, data.cursor ?? null, pageSize + 1),
    pageSize,
  )
  const inboxUrls = [...new Set(rows.flatMap(row => row.inboxUrl ?? []))]
  if (inboxUrls.length > 0) {
    await enqueueBulkDeliverPublishedActivity(
      inboxUrls.map(inboxUrl => ({
        activityId: data.activityId,
        activityType,
        sourceUserId: publication.user_id,
        inboxUrl,
        postId: data.postId,
      })),
    )
  }
  const result = { enqueued: inboxUrls.length }
  if (hasMore) return { result, next: nextPage(data, rows.at(-1)?.cursor) }
  await finishPostDistribution(data, activityType)
  return { result }
}

async function listPostAudience(
  userId: string,
  activityType: PostActivityType,
  after: string | null,
  limit: number,
): Promise<Array<{ cursor: string; inboxUrl: string | null }>> {
  if (activityType === 'Create') {
    const followers = await listRemoteFollowerInboxPage(userId, after, limit)
    return followers.map(row => ({ cursor: row.remoteActorId, inboxUrl: row.inboxUrl }))
  }
  const recipients = await listRecipientInboxPage(userId, after, limit)
  return recipients.map(row => ({ cursor: row.id, inboxUrl: row.inbox_url }))
}

async function finishPostDistribution(
  data: Extract<DistributeActivityData, { kind: 'post' }>,
  activityType: PostActivityType,
): Promise<void> {
  await markPostPublicationDistributed(data.postId, data.activityId)
  // An edit made while the post was still going out was left for now.
  if (activityType === 'Create') await syncPost(data.postId)
}

async function distributeFarewellPage(
  data: Extract<DistributeActivityData, { kind: 'farewell' }>,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  if (await isMemberFederated(data.userId)) {
    return { result: { enqueued: 0 } }
  }
  // Servers drop their follows with the account, so opting in again starts without followers.
  const [endedFollows, listed] = await Promise.all([
    endRemoteFollowsOfMember(data.userId, pageSize),
    listRecipientInboxPage(data.userId, data.cursor ?? null, pageSize + 1),
  ])
  const { rows, hasMore } = takePage(listed, pageSize)
  if (rows.length > 0) {
    await enqueueBulkDeliverFarewells(
      rows.map(recipient => ({
        activityId: recipient.id,
        activityType: 'Leave' as const,
        sourceUserId: data.userId,
        inboxUrl: recipient.inbox_url,
      })),
    )
  }
  return {
    result: { enqueued: rows.length },
    ...(hasMore || endedFollows > 0 ? { next: nextPage(data, rows.at(-1)?.id) } : {}),
  }
}

function takePage<TRow>(listed: TRow[], pageSize: number): { rows: TRow[]; hasMore: boolean } {
  return { rows: listed.slice(0, pageSize), hasMore: listed.length > pageSize }
}

/** The page number names the job: a page that only ended follows has no new cursor. */
function nextPage(
  data: DistributeActivityData,
  cursor: string | undefined,
): DistributeActivityData {
  return { ...data, page: (data.page ?? 0) + 1, ...(cursor ? { cursor } : {}) }
}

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
  const [expired, waiting] = splitDeparted(rows)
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

function splitDeparted(members: DepartedMember[]): [expired: string[], waiting: string[]] {
  const groups = Map.groupBy(members, member => member.is_expired)
  const ids = (isExpired: boolean) => (groups.get(isExpired) ?? []).map(member => member.id)
  return [ids(true), ids(false)]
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
