import { randomBytes } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { PrivateUser } from '@services/users/types'
import {
  beginTransaction,
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
  observeTestPostgresQueryPools,
  setPostAiSummaryMarkdownForTest,
  updatePostTitleMarkdown,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import {
  readClassifierRunDispatcherJobsForTest,
  removeClassifierRunDispatcherJobForTest,
} from '@voucha/test-helpers/classifier-run-queue-jobs'
import { getClassifierRunRequestFacts } from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import {
  insertTestCommunityPostReview,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers/entities/community-post-reviews'
import { setPostModerationContentSha256 } from '@voucha/test-helpers/entities/post-moderation'
import { createPost } from '@services/posts'
import { requestCommunityModerationRun } from '@services/communities/publications/moderation-run'
import { recoverCommunityModerationRunForPost } from '@services/communities/publications/moderation-run-recovery'
import { COMMUNITY_MODERATION_CLASSIFIER_SLUG } from '@voucha/types/entities/community-moderation-classifier'

const requestsOf = (postId: string) =>
  getClassifierRunRequestFacts(postId, COMMUNITY_MODERATION_CLASSIFIER_SLUG)

async function communityDispatchers(postId: string) {
  const jobs = await readClassifierRunDispatcherJobsForTest(postId)
  return jobs.filter(
    job =>
      (job.data as { classifier?: string }).classifier === COMMUNITY_MODERATION_CLASSIFIER_SLUG,
  )
}

describe('recoverCommunityModerationRunForPost', () => {
  let owner: PrivateUser
  let member: PrivateUser
  let administrator: PrivateUser
  let communityId: string

  async function insertPublishedPost() {
    const value = createRandomString(8)
    const postId = await insertTestPost({
      title: `Recover site ${value}`,
      slug: `recover-site-${value}`,
      markdown: 'Post under community rules',
      createdById: member.id,
      communityId,
    })
    await insertTestCommunityPostReview({
      communityId,
      postId,
      submittedById: member.id,
    })
    return postId
  }

  beforeAll(async () => {
    ;[owner, member, administrator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    const community = await insertTestCommunity({ createdById: owner.id })
    communityId = community.id
    await Promise.all([
      insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' }),
      insertTestCommunityMember({ communityId, userId: member.id, role: 'member' }),
      insertTestCommunityMember({ communityId, userId: administrator.id }),
    ])
  })

  it('returns false and enqueues nothing when creation bypassed moderation', async () => {
    const value = createRandomString(8)
    const post = await createPost(administrator, WEB_PROVENANCE, {
      community_id: communityId,
      title: `Bypass recovery ${value}`,
      markdown: 'Admin-created community post',
    })
    expect(post).toBeTruthy()

    await expect(recoverCommunityModerationRunForPost(post!.id)).resolves.toBe(false)
    expect(await requestsOf(post!.id)).toEqual([])
    expect(await communityDispatchers(post!.id)).toEqual([])
  })

  it('enqueues the dispatcher without rewriting requests when already armed', async () => {
    const postId = await insertPublishedPost()
    await using query = await beginTransaction()
    await expect(requestCommunityModerationRun(query, postId)).resolves.toBe(true)
    await query.commit()
    const before = await requestsOf(postId)
    expect(before).toHaveLength(1)
    // The setup commit queued the dispatcher, so only recovery's own enqueue may restore it.
    removeClassifierRunDispatcherJobForTest(COMMUNITY_MODERATION_CLASSIFIER_SLUG, postId)
    expect(await communityDispatchers(postId)).toEqual([])

    const observed = await observeTestPostgresQueryPools('/* upsertClassifierRunRequests */', () =>
      recoverCommunityModerationRunForPost(postId),
    )

    expect(observed.result).toBe(true)
    expect(observed.pools).toEqual([])
    expect(await requestsOf(postId)).toEqual(before)
    expect(await communityDispatchers(postId)).toHaveLength(1)
  })

  it('arms the request when none exists yet', async () => {
    const postId = await insertPublishedPost()

    await expect(recoverCommunityModerationRunForPost(postId)).resolves.toBe(true)

    expect(await requestsOf(postId)).toMatchObject([{ run_identity_id: null, stale_at: null }])
    expect(await communityDispatchers(postId)).toHaveLength(1)
  })

  type ReviewState = Omit<
    Parameters<typeof updateTestCommunityPostReviewState>[0],
    'communityId' | 'postId'
  >

  async function updateReview(postId: string, state: ReviewState) {
    await updateTestCommunityPostReviewState({ communityId, postId, ...state })
  }

  it.each<[string, () => Promise<string>]>([
    [
      'a rejected review',
      async () => {
        const postId = await insertPublishedPost()
        await updateReview(postId, { approvedAt: null, rejectedAt: new Date() })
        return postId
      },
    ],
    [
      'an unpublished review',
      async () => {
        const postId = await insertPublishedPost()
        await updateReview(postId, { unpublishedAt: new Date() })
        return postId
      },
    ],
    [
      'text a person already approved',
      async () => {
        const postId = await insertPublishedPost()
        const reviewedContentSha256 = randomBytes(32)
        await setPostModerationContentSha256(postId, reviewedContentSha256)
        await updateReview(postId, { reviewedContentSha256 })
        return postId
      },
    ],
    [
      'a post with only an AI summary to read',
      async () => {
        const postId = await insertPublishedPost()
        await setPostAiSummaryMarkdownForTest({ postId, aiSummaryMarkdown: 'Summary only' })
        await updatePostTitleMarkdown(postId, '', '')
        return postId
      },
    ],
  ])('requests and enqueues nothing for %s', async (_state, arrange) => {
    const postId = await arrange()

    await expect(recoverCommunityModerationRunForPost(postId)).resolves.toBe(false)

    expect(await requestsOf(postId)).toEqual([])
    expect(await communityDispatchers(postId)).toEqual([])
  })

  it('requests the current text when an older digest is still unsettled', async () => {
    const postId = await insertPublishedPost()
    await expect(recoverCommunityModerationRunForPost(postId)).resolves.toBe(true)
    const [older] = await requestsOf(postId)
    const current = randomBytes(32)
    await setPostModerationContentSha256(postId, current)

    await expect(recoverCommunityModerationRunForPost(postId)).resolves.toBe(true)

    const requests = await requestsOf(postId)
    expect(requests).toHaveLength(2)
    expect(requests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ input_sha256: older!.input_sha256, stale_at: expect.any(Date) }),
        expect.objectContaining({ input_sha256: current, stale_at: null }),
      ]),
    )
  })
})
