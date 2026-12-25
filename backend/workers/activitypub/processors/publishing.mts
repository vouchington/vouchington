import {
  finishPostDistribution,
  getPostActivityType,
  listPostDistributionPage,
  listReturnedMemberPostPage,
  syncPostPublication,
  takeFarewellPage,
} from '@services/activitypub-delivery'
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

async function distributePostPage(
  data: Extract<DistributeActivityData, { kind: 'post' }>,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  const { postId, activityId } = data
  const page = await listPostDistributionPage(postId, activityId, data.cursor ?? null, pageSize)
  if (!page) return { result: { enqueued: 0 } }
  const { activityType, sourceUserId, inboxUrls } = page
  if (inboxUrls.length > 0) {
    await enqueueBulkDeliverPublishedActivity(
      inboxUrls.map(inboxUrl => ({ activityId, activityType, sourceUserId, inboxUrl, postId })),
    )
  }
  const result = { enqueued: inboxUrls.length }
  if (page.hasMore) return { result, next: nextPage(data, page.cursor) }
  if (await finishPostDistribution(postId, activityId, activityType)) await syncPost(postId)
  return { result }
}

async function distributeFarewellPage(
  data: Extract<DistributeActivityData, { kind: 'farewell' }>,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  const page = await takeFarewellPage(data.userId, data.cursor ?? null, pageSize)
  if (page.rows.length > 0) {
    await enqueueBulkDeliverFarewells(
      page.rows.map(recipient => ({
        activityId: recipient.id,
        activityType: 'Leave' as const,
        sourceUserId: data.userId,
        inboxUrl: recipient.inbox_url,
      })),
    )
  }
  return withNextPage(data, page)
}

async function checkReturnedMemberPage(
  data: Extract<DistributeActivityData, { kind: 'return' }>,
  pageSize: number,
): Promise<Page<DistributeActivityData>> {
  const page = await listReturnedMemberPostPage(data.userId, data.cursor ?? null, pageSize)
  if (page.rows.length > 0) {
    await enqueueBulkSyncPosts(page.rows.map(postId => ({ postId, changeId: data.returnId })))
  }
  return withNextPage(data, page)
}

function withNextPage(
  data: DistributeActivityData,
  page: { rows: unknown[]; hasMore: boolean; cursor?: string },
): Page<DistributeActivityData> {
  return {
    result: { enqueued: page.rows.length },
    ...(page.hasMore ? { next: nextPage(data, page.cursor) } : {}),
  }
}

/** The page number names the job: a page that only ended follows has no new cursor. */
function nextPage(
  data: DistributeActivityData,
  cursor: string | undefined,
): DistributeActivityData {
  return { ...data, page: (data.page ?? 0) + 1, ...(cursor ? { cursor } : {}) }
}
