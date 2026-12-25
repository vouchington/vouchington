import { randomBytes, randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as moderation from '@modules/openai-utils/moderate'
import {
  checkPostClearance,
  ensureCurrentPostModerationVersion,
  projectPostClearance,
  resetPostClearance,
  updateClearanceStatus,
} from '@services/post-clearance'
import { getTestCurrentPostModerationVersion } from '@voucha/test-helpers/post-moderation-attempt-state'
import { blockPostLinkDestinationForTest } from '@voucha/test-helpers/post-link-edits'
import {
  createOpenAIModerationResponse,
  createSystemUser,
  createTestUrlWithHostname,
  createTestUser,
  getCommunityPostReviewStatus,
  getPostClearanceStatus,
  insertTestCommunity,
  insertTestPendingCommunityPostReview,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import {
  createClearanceEditHelpers,
  runWhileRejectionCommits,
  type ClearanceEditAuthor,
} from '@voucha/test-helpers/post-clearance-edits'
import { processPostUpdated } from '../../../entity-listeners/processors/posts.mts'
import { processSpamDetection } from '../../../moderation-signals/processors.mts'
import { handleOpenAIModerationOmniSingleJob } from '../openai-moderation-omni-single.mts'

// The OpenAI call is the provider edge; the listener and both clearance workers run for real.
const requestOpenAIModeration = vi.spyOn(moderation, 'requestOpenAIModeration')

async function runChecks(postId: string): Promise<void> {
  const version = await ensureCurrentPostModerationVersion(postId)
  await handleOpenAIModerationOmniSingleJob({
    name: 'openai-moderation.post',
    data: { versionId: version.id },
  } as Job)
  await processSpamDetection(version.id)
}

const { approvedPost, editPost, readPost } = createClearanceEditHelpers({
  runListener: processPostUpdated,
  runChecks,
})

describe('editing a post without changing its moderated content', () => {
  let author: ClearanceEditAuthor
  let staff: ClearanceEditAuthor

  beforeAll(async () => {
    ;[author, staff] = await Promise.all([
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
    await createSystemUser('automod')
  })

  beforeEach(() => {
    requestOpenAIModeration.mockReset()
    requestOpenAIModeration.mockImplementation(async () => createOpenAIModerationResponse())
  })

  afterAll(() => requestOpenAIModeration.mockRestore())

  const linkPost = async () =>
    approvedPost(author, { post_type: 'link', url_id: await createTestUrlWithHostname() })

  const flagNext = (categories: Parameters<typeof createOpenAIModerationResponse>[1]) =>
    requestOpenAIModeration.mockImplementationOnce(async () =>
      createOpenAIModerationResponse(true, categories),
    )

  const decide = (postId: string, status: 'rejected' | 'in_review') =>
    updateClearanceStatus(postId, status, staff.id, 'staff_or_user', {
      reasonCode: `staff_${status}`,
      platformOverride: true,
    })

  const states = [
    ['approved', 'approved', async () => {}],
    [
      'held by the checks',
      'in_review',
      async (postId: string) => {
        const post = await readPost(postId)
        flagNext({ harassment: true })
        await editPost(author, post, { markdown: `Flagged ${randomUUID()}` })
      },
    ],
    [
      'rejected by the checks',
      'rejected',
      async (postId: string) => {
        const post = await readPost(postId)
        flagNext({ 'sexual/minors': true })
        await editPost(author, post, { markdown: `Flagged ${randomUUID()}` })
      },
    ],
    ['held by staff', 'in_review', (postId: string) => decide(postId, 'in_review')],
    ['rejected by staff', 'rejected', (postId: string) => decide(postId, 'rejected')],
  ] as const

  it.each(states)(
    'keeps a post %s through a link edit and an unchanged resend',
    async (_label, status, reach) => {
      const post = await linkPost()
      await reach(post.id)
      const before = await readPost(post.id)
      expect(before.clearance_status).toBe(status)
      const version = await getTestCurrentPostModerationVersion(post.id)
      requestOpenAIModeration.mockClear()

      const urlId = await createTestUrlWithHostname()
      const relinked = await editPost(author, before, { url_id: urlId })
      const resent = await editPost(author, relinked, {
        title: before.title,
        markdown: before.markdown,
      })

      expect(relinked.url_id).toBe(urlId)
      for (const after of [relinked, resent]) {
        expect(after.clearance_status).toBe(status)
        expect(after.clearance_updated_at).toEqual(before.clearance_updated_at)
      }
      expect(await getTestCurrentPostModerationVersion(post.id)).toEqual(version)
      expect(requestOpenAIModeration).not.toHaveBeenCalled()
    },
  )

  it('keeps a pending post pending, and its outstanding check still decides it', async () => {
    const post = await linkPost()
    const markdown = `Waiting ${randomUUID()}`
    await editPost(author, post, { markdown }, { checks: false })

    const relinked = await editPost(
      author,
      post,
      { url_id: await createTestUrlWithHostname() },
      { checks: false },
    )

    expect(relinked.clearance_status).toBe('pending')
    await runChecks(post.id)
    await expect(getPostClearanceStatus(post.id)).resolves.toBe('approved')
  })

  it.each(['pending', 'rejected', 'removed'] as const)(
    'leaves a community review %s through link and text-restoring edits',
    async state => {
      const post = await linkPost()
      const community = await insertTestCommunity({ createdById: author.id })
      await insertTestPendingCommunityPostReview({ communityId: community.id, postId: post.id })
      await updateTestCommunityPostReviewState({
        communityId: community.id,
        postId: post.id,
        rejectedAt: state === 'rejected' ? new Date() : null,
        unpublishedAt: state === 'removed' ? new Date() : null,
      })
      const before = await getCommunityPostReviewStatus(community.id, post.id)

      const relinked = await editPost(author, post, { url_id: await createTestUrlWithHostname() })
      const changed = await editPost(author, relinked, { markdown: `Other ${randomUUID()}` })
      await editPost(author, changed, { markdown: post.markdown })

      expect(await getCommunityPostReviewStatus(community.id, post.id)).toEqual(before)
    },
  )

  it('refuses a blocked link and keeps the post approved', async () => {
    const post = await linkPost()
    const blocked = await createTestUrlWithHostname()
    await blockPostLinkDestinationForTest(blocked)

    await expect(editPost(author, post, { url_id: blocked })).rejects.toThrow('Domain is blocked')

    expect(await readPost(post.id)).toMatchObject({
      url_id: post.url_id,
      clearance_status: 'approved',
    })
  })

  it('decides text changed back to a checked version from its stored results', async () => {
    const post = await approvedPost(author)
    const changed = await editPost(author, post, { markdown: `Other ${randomUUID()}` })
    requestOpenAIModeration.mockClear()

    const restored = await editPost(author, changed, { markdown: post.markdown })

    expect(restored.clearance_status).toBe('approved')
    expect(requestOpenAIModeration).not.toHaveBeenCalled()
  })

  it('does not approve text changed back to a version the checks held', async () => {
    const post = await approvedPost(author)
    flagNext({ harassment: true })
    const heldText = `Flagged ${randomUUID()}`
    const held = await editPost(author, post, { markdown: heldText })
    const fixed = await editPost(author, held, { markdown: `Fixed ${randomUUID()}` })
    expect(fixed.clearance_status).toBe('approved')

    const restored = await editPost(author, fixed, { markdown: heldText })

    expect(restored.clearance_status).toBe('in_review')
  })

  /** A pending post whose current version already has passing results. */
  const pendingCheckedPost = async () => {
    const post = await approvedPost(author)
    // A reset with no edit, so no listener job runs behind the test.
    await resetPostClearance(post.id, author.id)
    await expect(getPostClearanceStatus(post.id)).resolves.toBe('pending')
    return post
  }

  it('replays stored results only for the content the listener processed', async () => {
    const post = await pendingCheckedPost()

    await projectPostClearance(post.id, randomBytes(32))

    await expect(getPostClearanceStatus(post.id)).resolves.toBe('pending')
  })

  it('keeps a rejection committed while a check waited for the post', async () => {
    const post = await pendingCheckedPost()
    await runWhileRejectionCommits(post.id, () => checkPostClearance(post.id))

    await expect(getPostClearanceStatus(post.id)).resolves.toBe('rejected')
  })
})
