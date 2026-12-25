import { randomBytes, randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  getTestPostReviewVersion,
  insertTestAgentModeration,
  insertTestCommunity,
  insertTestCommunityAgentPrompt,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
  insertTestPost,
  setPostLLMModerationContentSha256,
  updateTestCommunityPostReviewState,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { deliverModerationAppealForTest } from '@voucha/test-helpers/services/moderation-appeals/resolution.fixtures'
import type { PrivateUser } from '@services/users/types'
import { getModerationSystemUserId } from '@services/users/system-users'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import { resolveModerationAppealAccept } from '@services/moderation-appeals/resolve'
import {
  recordAutomodActionFeedback,
  searchRecentAutomodActions,
} from '@services/moderation-training'
import { holdPostForAutomodFlag } from './agent-moderate.mts'
import { removeWaitingPostForAutomodRule } from './automod-waiting-decisions.mts'
import { searchPendingPosts } from './get.mts'
import { approvePublication } from './moderate.mts'
import {
  encodeCommunityModerationQueueCursor,
  searchCommunityModerationQueue,
} from './moderation-queue.mts'

let author: PrivateUser
let staff: PrivateUser

async function createQueue() {
  const owner = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  const rule = await insertTestCommunityAgentPrompt({
    communityId: community.id,
    createdById: owner.id,
    slotAllocated: true,
  })
  return { owner, communityId: community.id, rule }
}

type Queue = Awaited<ReturnType<typeof createQueue>>

/** A community post with its own content digest and no review row yet. Ids ascend by call. */
async function createPost(queue: Queue) {
  const postId = await insertTestPost({
    createdById: author.id,
    slug: `queue-order-${randomUUID()}`,
    title: `Queue order ${randomUUID()}`,
    markdown: 'Queue order content.',
    communityId: queue.communityId,
  })
  const contentSha256 = randomBytes(32)
  await setPostLLMModerationContentSha256(postId, contentSha256)
  return { postId, contentSha256 }
}

type QueuePost = Awaited<ReturnType<typeof createPost>>

/** Submits in one transaction, so the posts entered the queue at the same instant. */
async function submit(queue: Queue, ...posts: QueuePost[]) {
  await using query = await beginTransaction()
  for (const { postId } of posts) {
    await insertTestPendingCommunityPostReview(
      { communityId: queue.communityId, postId, submittedById: author.id },
      { query },
    )
  }
  await query.commit()
}

async function publish(queue: Queue, ...posts: QueuePost[]) {
  for (const { postId } of posts) {
    await insertTestCommunityPostReview({
      communityId: queue.communityId,
      postId,
      submittedById: author.id,
    })
  }
}

/** Holds in one transaction, as the classifier does, so the posts re-entered at the same instant. */
async function hold(queue: Queue, ...posts: QueuePost[]) {
  const moderationSystemUserId = await getModerationSystemUserId()
  await using query = await beginTransaction()
  for (const post of posts) {
    const held = await holdPostForAutomodFlag(query, {
      ...post,
      communityId: queue.communityId,
      ruleId: queue.rule.id,
      ruleText: queue.rule.prompt,
      moderationSystemUserId,
    })
    expect(held).toBe(true)
  }
  await query.commit()
}

async function approve(queue: Queue, post: QueuePost) {
  await approvePublication(queue.owner, queue.communityId, post.postId, {
    reviewVersion: await getTestPostReviewVersion(post.postId),
  })
}

async function pendingPage(queue: Queue, limit: number, after?: string) {
  const page = await searchPendingPosts(queue.communityId, { limit, after })
  return {
    ids: page.results.map(post => post.id as string),
    next: page.page_info.has_next_page ? page.page_info.end_cursor! : undefined,
  }
}

async function moderationPage(queue: Queue, limit: number, after?: string) {
  const page = await searchCommunityModerationQueue(queue.communityId, { limit, after })
  return {
    ids: page.entries.map(entry => entry.id),
    next: page.hasNextPage ? encodeCommunityModerationQueueCursor(page.entries.at(-1)!) : undefined,
  }
}

const lists = [
  ['pending posts', pendingPage],
  ['moderation queue', moderationPage],
] as const

async function readAll(queue: Queue, load: typeof pendingPage, limit: number, after?: string) {
  const ids: string[] = []
  let cursor = after
  for (let step = 0; step < 10; step++) {
    const page = await load(queue, limit, cursor)
    ids.push(...page.ids)
    cursor = page.next
    if (!cursor) break
  }
  return ids
}

/** Holds and submissions interleaved, with a tie in each. Returns the newest-first order. */
async function createMixedQueue() {
  const queue = await createQueue()
  const posts = []
  for (let index = 0; index < 5; index++) posts.push(await createPost(queue))
  const [heldA, heldB, tiedC, tiedD, lastE] = posts as [
    QueuePost,
    QueuePost,
    QueuePost,
    QueuePost,
    QueuePost,
  ]
  await publish(queue, heldA, heldB)
  await submit(queue, tiedC, tiedD)
  await hold(queue, heldA, heldB)
  await submit(queue, lastE)
  const order = [lastE, heldB, heldA, tiedD, tiedC].map(post => post.postId)
  return { queue, order, heldA, heldB, tiedC, tiedD, lastE }
}

describe('approval queue order', () => {
  beforeAll(async () => {
    ;[author, staff] = await Promise.all([
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
  })

  describe.each(lists)('%s order', (_name, load) => {
    it.each([1, 2, 5])(
      'lists the latest to enter the queue first across pages of %i',
      async limit => {
        const { queue, order } = await createMixedQueue()

        expect(await readAll(queue, load, limit)).toEqual(order)
      },
    )

    it('neither skips nor repeats an unchanged post when others move between pages', async () => {
      const { queue, order, heldB, lastE } = await createMixedQueue()
      const published = await createPost(queue)
      await publish(queue, published)
      const first = await load(queue, 2)
      expect(first.ids).toEqual(order.slice(0, 2))

      await approve(queue, lastE)
      await approve(queue, heldB)
      await hold(queue, published)
      const submitted = await createPost(queue)
      await submit(queue, submitted)

      expect(await readAll(queue, load, 2, first.next)).toEqual(order.slice(2))
      expect((await load(queue, 2)).ids).toEqual([submitted.postId, published.postId])
    })

    it('moves a post held again after an edit back to the top', async () => {
      const queue = await createQueue()
      const earlier = await createPost(queue)
      await submit(queue, earlier)
      const edited = await createPost(queue)
      await publish(queue, edited)
      await hold(queue, edited)
      await approve(queue, edited)
      const newer = await createPost(queue)
      await submit(queue, newer)

      const contentSha256 = randomBytes(32)
      await setPostLLMModerationContentSha256(edited.postId, contentSha256)
      await hold(queue, { ...edited, contentSha256 })

      expect(await readAll(queue, load, 1)).toEqual(
        [edited, newer, earlier].map(post => post.postId),
      )
    })
  })

  describe.each(lists)('%s order after staff send a post back', (_name, load) => {
    /** Three waiting posts; the middle one is the one that leaves and comes back. */
    async function waitingQueue() {
      const queue = await createQueue()
      const older = await createPost(queue)
      const returned = await createPost(queue)
      const newer = await createPost(queue)
      await submit(queue, older)
      await submit(queue, returned)
      await submit(queue, newer)
      return { queue, returned, order: [returned, newer, older].map(post => post.postId) }
    }

    it('moves a post to the top when an accepted appeal returns it', async () => {
      const { queue, returned, order } = await waitingQueue()
      await updateTestCommunityPostReviewState({
        communityId: queue.communityId,
        postId: returned.postId,
        unpublishedAt: new Date(),
      })
      const { appeal } = await createModerationAppeal(
        author,
        WEB_PROVENANCE,
        parseCreateModerationAppealInput({
          target_type: 'removal',
          target_id: returned.postId,
          appeal_reason: 'My post was wrongly removed.',
        }),
      )
      await deliverModerationAppealForTest(staff.id, appeal.id)
      await resolveModerationAppealAccept(staff, appeal.id, 'staff_or_user')

      expect(await readAll(queue, load, 1)).toEqual(order)
    })

    it('moves a post to the top when automod feedback reinstates it', async () => {
      const { queue, returned, order } = await waitingQueue()
      await insertTestAgentModeration({
        postId: returned.postId,
        agentId: queue.rule.agent_id,
        promptId: queue.rule.id,
        flagged: true,
      })
      const moderationSystemUserId = await getModerationSystemUserId()
      const reviewVersion = await getTestPostReviewVersion(returned.postId)
      await using query = await beginTransaction()
      const removed = await removeWaitingPostForAutomodRule(query, {
        ...returned,
        communityId: queue.communityId,
        reviewVersion,
        ruleId: queue.rule.id,
        ruleText: queue.rule.prompt,
        moderationSystemUserId,
      })
      await query.commit()
      expect(removed).toBe(true)
      const { actions } = await searchRecentAutomodActions(queue.communityId, {
        sourceType: 'community_prompt',
        limit: 5,
      })
      await recordAutomodActionFeedback({
        communityId: queue.communityId,
        sourceKey: actions[0]!.source_key,
        actorUserId: queue.owner.id,
        outcome: 'false_positive',
        action: 'reinstate',
      })

      expect(await readAll(queue, load, 1)).toEqual(order)
    })
  })
})
