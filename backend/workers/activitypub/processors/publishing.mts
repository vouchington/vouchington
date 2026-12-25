import {
  getPostActivityType,
  getPostPublication,
  isMemberFederated,
  listPublishedPostPage,
  listRecipientInboxPage,
  markPostPublicationDistributed,
  syncPostPublication,
  type PostActivityType,
} from '@services/activitypub-delivery'
import { endRemoteFollowsOfMember } from '@services/ap-inbox-activities/end-member-follows'
import { listInboxesReachedEarlier, listRemoteFollowerInboxPage } from '@services/remote-actors'
import {
  enqueueBulkDeliverFarewells,
  enqueueBulkDeliverPublishedActivity,
  enqueueBulkDistributeActivity,
  enqueueBulkSyncPosts,
  type DistributeActivityData,
} from '@queues/activitypub/enqueues/publishing'

export type Page<TData> = { result: { enqueued: number }; next?: TData }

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
  if (data.kind === 'post') return distributePostPage(data, pageSize)
  return data.kind === 'farewell'
    ? distributeFarewellPage(data, pageSize)
    : checkReturnedMemberPage(data, pageSize)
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
  const listed = [...new Set(rows.flatMap(row => row.inboxUrl ?? []))]
  // Followers are paged one by one, and a large server has some on every page.
  const reached =
    activityType === 'Create' && data.cursor && listed.length > 0
      ? await listInboxesReachedEarlier(publication.user_id, listed, data.cursor, data.activityId)
      : new Set<string>()
  const inboxUrls = listed.filter(inboxUrl => !reached.has(inboxUrl))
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
  // An edit made meanwhile was left for now, or undone after its hash was recorded.
  if (activityType !== 'Delete') await syncPost(data.postId)
}

async function distributeFarewellPage(
  data: Extract<DistributeActivityData, { kind: 'farewell' }>,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  if (await isMemberFederated(data.userId)) {
    return { result: { enqueued: 0 } }
  }
  // Servers drop their follows with the account, so the ones here end too.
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

// Changes made while the member was out were ignored, and a server that never got the goodbye still
// holds the posts.
async function checkReturnedMemberPage(
  data: Extract<DistributeActivityData, { kind: 'return' }>,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  if (!(await isMemberFederated(data.userId))) return { result: { enqueued: 0 } }
  const { rows: postIds, hasMore } = takePage(
    await listPublishedPostPage(data.userId, data.cursor ?? null, pageSize + 1),
    pageSize,
  )
  if (postIds.length > 0) {
    await enqueueBulkSyncPosts(postIds.map(postId => ({ postId, changeId: data.returnId })))
  }
  return {
    result: { enqueued: postIds.length },
    ...(hasMore ? { next: nextPage(data, postIds.at(-1)) } : {}),
  }
}

export function takePage<TRow>(
  listed: TRow[],
  pageSize: number,
): { rows: TRow[]; hasMore: boolean } {
  return { rows: listed.slice(0, pageSize), hasMore: listed.length > pageSize }
}

/** The page number names the job: a page that only ended follows has no new cursor. */
function nextPage(
  data: DistributeActivityData,
  cursor: string | undefined,
): DistributeActivityData {
  return { ...data, page: (data.page ?? 0) + 1, ...(cursor ? { cursor } : {}) }
}
