import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as moderation from '@modules/openai-utils/moderate'
import { ensureCurrentPostModerationVersion, updateClearanceStatus } from '@services/post-clearance'
import { searchPostsForAdminReview } from '@services/post-clearance/search-review-queue'
import { setPostClearanceStatus } from '@services/post-clearance/update-status'
import {
  createOpenAIModerationResponse,
  createSystemUser,
  createTestUrlWithHostname,
  createTestUser,
} from '@voucha/test-helpers'
import {
  acceptPostRemovalAppeal,
  createClearanceEditHelpers,
  openPostRemovalAppeal,
  type ClearanceEditAuthor,
} from '@voucha/test-helpers/post-clearance-edits'
import { processPostUpdated } from '../../../entity-listeners/processors/posts.mts'
import { processSpamDetection } from '../../../moderation-signals/processors.mts'
import { handleOpenAIModerationOmniSingleJob } from '../openai-moderation-omni-single.mts'

// The OpenAI call is the provider edge; the listener and both clearance workers run for real.
const requestOpenAIModeration = vi.spyOn(moderation, 'requestOpenAIModeration')

const { approvedPost, editPost, readPost } = createClearanceEditHelpers({
  runListener: processPostUpdated,
  runChecks: async postId => {
    const version = await ensureCurrentPostModerationVersion(postId)
    await handleOpenAIModerationOmniSingleJob({
      name: 'openai-moderation.post',
      data: { versionId: version.id },
    } as Job)
    await processSpamDetection(version.id)
  },
})

describe('editing a post staff decided', () => {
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

  const decide = (postId: string, status: 'approved' | 'rejected' | 'in_review' | 'pending') =>
    updateClearanceStatus(postId, status, staff.id, 'staff_or_user', {
      reasonCode: `staff_${status}`,
      platformOverride: true,
    })

  const newText = () => ({ markdown: `Edited text ${randomUUID()}` })

  const queued = async (postId: string) =>
    (await searchPostsForAdminReview(staff, { limit: 100 })).results.some(row => row.id === postId)

  it.each(['rejected', 'in_review', 'pending'] as const)(
    'sends a staff %s post back to staff after a text edit that passes both checks',
    async status => {
      const post = await approvedPost(author)
      await decide(post.id, status)
      requestOpenAIModeration.mockClear()

      const edited = await editPost(author, post, newText())

      expect(requestOpenAIModeration).toHaveBeenCalledOnce()
      expect(edited.clearance_status).toBe('in_review')
      expect(edited.clearance_reason).toBe('moderation_review_required')
      await expect(queued(post.id)).resolves.toBe(true)
    },
  )

  it('holds over repeated edits, old text and a link change until staff approve', async () => {
    const post = await approvedPost(author, {
      post_type: 'link',
      url_id: await createTestUrlWithHostname(),
    })
    const original = post.markdown
    await decide(post.id, 'rejected')

    const edits = [
      newText(),
      { markdown: original },
      { ...newText(), url_id: await createTestUrlWithHostname() },
    ]
    for (const changes of edits) {
      const edited = await editPost(author, post, changes)
      expect(edited.clearance_status).toBe('in_review')
    }

    await decide(post.id, 'approved')
    expect((await readPost(post.id)).clearance_status).toBe('approved')
    const afterApproval = await editPost(author, post, newText())
    expect(afterApproval.clearance_status).toBe('approved')
  })

  it('does not approve a version staff rejected, even after approving a later one', async () => {
    const post = await approvedPost(author)
    const rejectedText = post.markdown
    await decide(post.id, 'rejected')
    await editPost(author, post, newText())
    await decide(post.id, 'approved')
    requestOpenAIModeration.mockClear()

    const reverted = await editPost(author, post, { markdown: rejectedText })

    expect(requestOpenAIModeration).not.toHaveBeenCalled()
    expect(reverted.clearance_status).toBe('in_review')
    await expect(queued(post.id)).resolves.toBe(true)
  })

  it('holds a staff decision made on top of an automatic one', async () => {
    const post = await approvedPost(author)
    requestOpenAIModeration.mockImplementationOnce(async () =>
      createOpenAIModerationResponse(true, { harassment: true }),
    )
    const flagged = await editPost(author, post, newText())
    await decide(flagged.id, 'rejected')

    const edited = await editPost(author, post, newText())

    expect(edited.clearance_status).toBe('in_review')
  })

  it('lets the checks decide again after an automatic hold', async () => {
    const post = await approvedPost(author)
    requestOpenAIModeration.mockImplementationOnce(async () =>
      createOpenAIModerationResponse(true, { harassment: true }),
    )
    const flagged = await editPost(author, post, newText())
    expect(flagged.clearance_status).toBe('in_review')

    const fixed = await editPost(author, post, newText())

    expect(fixed.clearance_status).toBe('approved')
  })

  it('keeps an approval a person gave over stored results that asked for review', async () => {
    const post = await approvedPost(author)
    requestOpenAIModeration.mockImplementationOnce(async () =>
      createOpenAIModerationResponse(true, { harassment: true }),
    )
    const flagged = await editPost(author, post, newText())
    // An accepted appeal approves without a platform override.
    await setPostClearanceStatus(flagged.id, 'approved', staff.id)

    const unchanged = await editPost(author, post, { markdown: flagged.markdown })
    expect(unchanged.clearance_status).toBe('approved')

    const relinked = await editPost(author, post, { title: flagged.title })
    expect(relinked.clearance_status).toBe('approved')
  })

  it('publishes the edited post on an accepted appeal and keeps it through a link edit', async () => {
    const post = await approvedPost(author, {
      post_type: 'link',
      url_id: await createTestUrlWithHostname(),
    })
    await decide(post.id, 'rejected')
    // Opened before the edit: a post in review offers no new platform appeal.
    const appealId = await openPostRemovalAppeal(author, post.id)
    const edited = await editPost(author, post, newText())
    expect(edited.clearance_status).toBe('in_review')

    await acceptPostRemovalAppeal(staff, appealId)
    expect((await readPost(post.id)).clearance_status).toBe('approved')

    const relinked = await editPost(author, post, { url_id: await createTestUrlWithHostname() })
    expect(relinked.clearance_status).toBe('approved')
  })
})
