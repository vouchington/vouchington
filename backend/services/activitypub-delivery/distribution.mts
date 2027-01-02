import { endRemoteFollowsOfMember } from '@services/ap-inbox-activities/end-member-follows'
import { listInboxesReachedEarlier, listRemoteFollowerInboxPage } from '@services/remote-actors'
import { isMemberFederated } from './eligibility.mts'
import {
  getPostActivityType,
  getPostPublication,
  listPublishedPostPage,
  listStalledPostPublications,
  markPostPublicationDistributed,
} from './post-publications.mts'
import {
  listDepartedMembers,
  listRecipientInboxPage,
  removeRecipientInboxBatch,
  settleDepartures,
  type DepartedMember,
  type RecipientInbox,
} from './recipient-inboxes.mts'
import type { PostActivityType } from './types.mts'
import { logger } from '@ts-shared/utils/logger'

/** `cursor` is that of the last row read, and `hasMore` says whether another page is due. */
type DistributionPage<TRow> = { rows: TRow[]; hasMore: boolean; cursor?: string }

type PostDistributionPage = {
  activityType: PostActivityType
  sourceUserId: string
  inboxUrls: string[]
  hasMore: boolean
  cursor?: string
}

/**
 * The servers one page of a post's distribution goes to. Null when a newer activity replaced this
 * one: that activity has its own distribution.
 */
export async function listPostDistributionPage(
  postId: string,
  activityId: string,
  after: string | null,
  pageSize: number,
): Promise<PostDistributionPage | null> {
  const publication = await getPostPublication(postId)
  if (publication?.activity_id !== activityId) return null
  const activityType = getPostActivityType(publication)
  const sourceUserId = publication.user_id
  const { rows, hasMore } = takePage(
    await listPostAudience(sourceUserId, activityType, after, pageSize + 1),
    pageSize,
  )
  const listed = [...new Set(rows.flatMap(row => row.inboxUrl ?? []))]
  // Followers are paged one by one, and a large server has some on every page.
  const reached =
    activityType === 'Create' && after && listed.length > 0
      ? await listInboxesReachedEarlier(sourceUserId, listed, after, activityId)
      : new Set<string>()
  return {
    activityType,
    sourceUserId,
    inboxUrls: listed.filter(inboxUrl => !reached.has(inboxUrl)),
    hasMore,
    cursor: rows.at(-1)?.cursor,
  }
}

// A new post goes to the servers of current followers. An edit or a deletion goes to every server
// that was ever sent something, because a copy outlives the follow.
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

/**
 * Records that every server was told. Returns whether the post must be checked again: an edit made
 * meanwhile was left for now, or undone after its hash was recorded.
 */
export async function finishPostDistribution(
  postId: string,
  activityId: string,
  activityType: PostActivityType,
): Promise<boolean> {
  await markPostPublicationDistributed(postId, activityId)
  return activityType !== 'Delete'
}

/**
 * Ends a page of the follows of a member who left, because servers drop theirs with the account, and
 * lists the servers to say goodbye to. Nothing for a member who came back.
 */
export async function takeFarewellPage(
  userId: string,
  after: string | null,
  pageSize: number,
): Promise<DistributionPage<RecipientInbox>> {
  if (await isMemberFederated(userId)) return { rows: [], hasMore: false }
  const [endedFollows, listed] = await Promise.all([
    endRemoteFollowsOfMember(userId, pageSize),
    listRecipientInboxPage(userId, after, pageSize + 1),
  ])
  const { rows, hasMore } = takePage(listed, pageSize)
  return { rows, hasMore: hasMore || endedFollows > 0, cursor: rows.at(-1)?.id }
}

/**
 * Posts to check for a member who came back. Changes made while the member was out were ignored, and
 * a server that never got the goodbye still holds the posts.
 */
export async function listReturnedMemberPostPage(
  userId: string,
  after: string | null,
  pageSize: number,
): Promise<DistributionPage<string>> {
  if (!(await isMemberFederated(userId))) return { rows: [], hasMore: false }
  const page = takePage(await listPublishedPostPage(userId, after, pageSize + 1), pageSize)
  return { ...page, cursor: page.rows.at(-1) }
}

/** Posts whose distribution stopped halfway. */
export async function listStalledPostPage(
  after: string | null,
  pageSize: number,
): Promise<DistributionPage<{ post_id: string; activity_id: string }>> {
  const page = takePage(await listStalledPostPublications(after, pageSize + 1), pageSize)
  return { ...page, cursor: page.rows.at(-1)?.post_id }
}

/**
 * Settles a page of members who left. Those with no server left to tell are done, and servers silent
 * for too long are given up. `waiting` are the members who still owe a goodbye.
 */
export async function settleDeparturePage(
  after: string | null,
  pageSize: number,
): Promise<{ checked: number; waiting: string[]; hasMore: boolean; cursor?: string }> {
  const { rows, hasMore } = takePage(await listDepartedMembers(after, pageSize + 1), pageSize)
  const { settled, expired, waiting } = groupDeparted(rows)
  if (settled.length > 0) await settleDepartures(settled)
  // Capped per page: the next hourly run removes what is left.
  if (expired.length > 0) await giveUpOnServers(expired, pageSize)
  return { checked: rows.length, waiting, hasMore, cursor: rows.at(-1)?.id }
}

/** These rows are the only record of who may still hold the posts, so removing them leaves a trace. */
async function giveUpOnServers(userIds: string[], limit: number): Promise<void> {
  const removed = await removeRecipientInboxBatch(userIds, limit)
  if (removed > 0) {
    logger.info('Abandoned ActivityPub departure deliveries', {
      event: 'activitypub_departure_deliveries_abandoned',
      removed,
    })
  }
}

function groupDeparted(members: DepartedMember[]) {
  const owed = members.filter(member => member.is_owed)
  const ids = (group: DepartedMember[]) => group.map(member => member.id)
  return {
    settled: ids(members.filter(member => !member.is_owed)),
    expired: ids(owed.filter(member => member.is_expired)),
    waiting: ids(owed.filter(member => !member.is_expired)),
  }
}

function takePage<TRow>(listed: TRow[], pageSize: number): { rows: TRow[]; hasMore: boolean } {
  return { rows: listed.slice(0, pageSize), hasMore: listed.length > pageSize }
}
