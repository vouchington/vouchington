import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as moderation from '@modules/openai-utils/moderate'
import {
  ensureCurrentPostModerationVersion,
  resetPostClearance,
  updateClearanceStatus,
} from '@services/post-clearance'
import { createPost } from '@services/posts/index'
import { getModerationSystemUserId } from '../../../../services/users/system-users.mts'
import {
  createOpenAIModerationResponse,
  createSystemUser,
  createTestUser,
  getPostClearanceStatus,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import {
  getLatestPostClearanceTransparencyCategories,
  getTestCurrentPostClearance,
} from '@voucha/test-helpers/entities/post-clearance-reads'
import {
  acceptPostRemovalAppeal,
  openPostRemovalAppeal,
  type ClearanceEditAuthor,
} from '@voucha/test-helpers/post-clearance-edits'
import { processSpamDetection } from '../../../moderation-signals/processors.mts'
import { handleOpenAIModerationOmniSingleJob } from '../openai-moderation-omni-single.mts'

// The OpenAI call is the provider edge; the checks, appeal services and clearance gate are real.
const requestOpenAIModeration = vi.spyOn(moderation, 'requestOpenAIModeration')

describe('an OpenAI result that arrives after staff decided', () => {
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

  /** Staff reject while the OpenAI check is outstanding, then accept the author's appeal. */
  async function appealApprovedPost() {
    const post = (await createPost(author, WEB_PROVENANCE, {
      post_type: 'discussion',
      title: `Late result ${randomUUID()}`,
      markdown: `Late result ${randomUUID()}`,
    }))!
    const version = await ensureCurrentPostModerationVersion(post.id)
    await processSpamDetection(version.id)
    await updateClearanceStatus(post.id, 'rejected', staff.id, 'staff_or_user', {
      reasonCode: 'staff_rejected',
      platformOverride: true,
    })
    await acceptPostRemovalAppeal(staff, await openPostRemovalAppeal(author, post.id))
    await expect(getPostClearanceStatus(post.id)).resolves.toBe('approved')

    const runOpenAICheck = async (
      categories: Parameters<typeof createOpenAIModerationResponse>[1],
    ) => {
      requestOpenAIModeration.mockImplementationOnce(async () =>
        createOpenAIModerationResponse(true, categories),
      )
      await handleOpenAIModerationOmniSingleJob({
        name: 'openai-moderation.post',
        data: { versionId: version.id },
      } as Job)
    }
    return { postId: post.id, runOpenAICheck }
  }

  it.each([
    ['sexual_minors', { 'sexual/minors': true }, 'rejected'],
    ['review', { harassment: true }, 'in_review'],
  ] as const)(
    'still acts on an approved post for a %s result',
    async (_label, categories, status) => {
      const { postId, runOpenAICheck } = await appealApprovedPost()

      await runOpenAICheck(categories)

      expect(await getTestCurrentPostClearance(postId)).toMatchObject({
        clearance_status: status,
        clearance_changed_by_id: await getModerationSystemUserId(),
        clearance_is_platform_override: false,
      })
    },
  )

  it('records a sexual_minors rejection of a pending post as the automatic decision', async () => {
    const { postId, runOpenAICheck } = await appealApprovedPost()
    // Pending again with the staff result still on its version, as between a reset and its listener.
    await resetPostClearance(postId, author.id)
    await expect(getPostClearanceStatus(postId)).resolves.toBe('pending')

    await runOpenAICheck({ 'sexual/minors': true })

    expect(await getTestCurrentPostClearance(postId)).toMatchObject({
      clearance_status: 'rejected',
      clearance_changed_by_id: await getModerationSystemUserId(),
      clearance_is_platform_override: false,
    })
    await expect(getLatestPostClearanceTransparencyCategories(postId)).resolves.toEqual([
      'openai_omni',
    ])
  })
})
