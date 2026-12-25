import { createHash, randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as storyPostAgent from '@agents/story-post'
import * as moderation from '@modules/openai-utils/moderate'
import type { StoryPostJobData } from '@queues/ai-agents/types'
import {
  checkPostClearance,
  ensureCurrentPostModerationVersion,
  reconcilePostModerationWork,
  recordPostModerationDisposition,
  resetPostClearance,
  updateClearanceStatus,
} from '@services/post-clearance'
import { getPostByAny } from '@services/posts/get'
import { updateStoryPostAgentResult } from '@services/posts/update-story-post-agent-result'
import { prepareStoryPost } from '@services/stories/story-posts'
import { upsertSystemUser } from '@services/users/system-users'
import {
  createOpenAIModerationResponse,
  createSystemUser,
  createTestUser,
  createTestUrlWithHostname,
  insertTestRssFeedItem,
  insertTestStory,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { getTestCurrentPostClearance } from '@voucha/test-helpers/entities/post-clearance-reads'
import { handleOpenAIModerationOmniSingleJob } from '../../../openai-moderation/processors/openai-moderation-omni-single.mts'
import { processSpamDetection } from '../../../moderation-signals/processors.mts'
import { processStoryPost } from '../process-story-post.mts'

// Both model calls are provider edges; the story job, the clearance gate and both checks run for real.
const callStoryPostAgent = vi.spyOn(storyPostAgent, 'callStoryPostAgent')
const requestOpenAIModeration = vi.spyOn(moderation, 'requestOpenAIModeration')

/** Runs the two check jobs that admission queues for the post's current version. */
async function runChecks(postId: string): Promise<void> {
  const version = await ensureCurrentPostModerationVersion(postId)
  await handleOpenAIModerationOmniSingleJob({
    name: 'openai-moderation.post',
    data: { versionId: version.id },
  } as Job)
  await processSpamDetection(version.id)
}

/** A forced story-agent job, as item assignment, removal and clustering queue it. */
async function regenerate(postId: string, summary: string): Promise<void> {
  callStoryPostAgent.mockResolvedValueOnce({ title: 'Unused', ai_summary_markdown: summary })
  await processStoryPost({ data: { post_id: postId, force: true } } as Job<StoryPostJobData>)
}

const status = async (postId: string) =>
  (await getTestCurrentPostClearance(postId))!.clearance_status

const newSummary = () => `Story summary ${randomUUID()}`

describe('clearance of a regenerated story post', () => {
  let creator: Awaited<ReturnType<typeof createTestUser>>
  let staff: Awaited<ReturnType<typeof createTestUser>>

  beforeAll(async () => {
    ;[creator, staff] = await Promise.all([
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
      upsertSystemUser('story-teller'),
      createSystemUser('automod'),
    ])
  })

  beforeEach(() => {
    callStoryPostAgent.mockReset()
    requestOpenAIModeration.mockReset()
    requestOpenAIModeration.mockImplementation(async () => createOpenAIModerationResponse())
  })

  /** A story post with no summary yet, over the two items a story post needs. */
  async function storyPost(): Promise<string> {
    const story = await insertTestStory({ title: `Regenerated story ${randomUUID()}` })
    const [{ id: rssFeedId }, urlId] = await Promise.all([
      createTestRssFeed({}),
      createTestUrlWithHostname(),
    ])
    await Promise.all(
      [randomUUID(), randomUUID()].map(async guid => {
        const itemData = { title: `Item ${guid}`, link: `https://example.com/${guid}` }
        const itemId = await insertTestRssFeedItem({
          rssFeedId,
          urlId,
          guid,
          itemData,
          contentSha256: createHash('sha256').update(JSON.stringify(itemData)).digest(),
        })
        await setTestItemStoryId(itemId, story.id)
      }),
    )
    const prepared = await prepareStoryPost(story.id, creator)
    await prepared.finalize()
    return prepared.response.post.id
  }

  afterAll(() => {
    callStoryPostAgent.mockRestore()
    requestOpenAIModeration.mockRestore()
  })

  async function approvedStoryPost() {
    const postId = await storyPost()
    const summary = newSummary()
    await regenerate(postId, summary)
    await runChecks(postId)
    await expect(status(postId)).resolves.toBe('approved')
    return { postId, summary }
  }

  const flagNext = () =>
    requestOpenAIModeration.mockImplementationOnce(async () =>
      createOpenAIModerationResponse(true, { harassment: true }),
    )

  it('keeps an approved story approved when the summary comes back unchanged', async () => {
    const { postId, summary } = await approvedStoryPost()
    const before = await getTestCurrentPostClearance(postId)
    requestOpenAIModeration.mockClear()

    await regenerate(postId, summary)
    await runChecks(postId)

    expect(await getTestCurrentPostClearance(postId)).toEqual(before)
    expect(requestOpenAIModeration).not.toHaveBeenCalled()
  })

  it('keeps an approved story approved through a recovery of the same summary', async () => {
    const { postId, summary } = await approvedStoryPost()

    await updateStoryPostAgentResult(postId, '', summary, 'recover')
    await runChecks(postId)

    await expect(status(postId)).resolves.toBe('approved')
  })

  it('leaves new text pending until both checks have run', async () => {
    const { postId } = await approvedStoryPost()
    const summary = newSummary()

    await regenerate(postId, summary)

    await expect(status(postId)).resolves.toBe('pending')
    await runChecks(postId)
    await expect(status(postId)).resolves.toBe('approved')
  })

  it('decides a summary that returns to an already checked text', async () => {
    const { postId, summary } = await approvedStoryPost()
    await regenerate(postId, newSummary())
    await runChecks(postId)
    requestOpenAIModeration.mockClear()

    await regenerate(postId, summary)
    await runChecks(postId)

    await expect(status(postId)).resolves.toBe('approved')
    expect(requestOpenAIModeration).not.toHaveBeenCalled()
  })

  it('holds a summary that returns to a text the checks held', async () => {
    const { postId } = await approvedStoryPost()
    const held = newSummary()
    flagNext()
    await regenerate(postId, held)
    await runChecks(postId)
    await expect(status(postId)).resolves.toBe('in_review')
    await regenerate(postId, newSummary())
    await runChecks(postId)
    await expect(status(postId)).resolves.toBe('approved')

    await regenerate(postId, held)
    await runChecks(postId)

    await expect(status(postId)).resolves.toBe('in_review')
  })

  it('keeps a story the checks held in review when the summary comes back unchanged', async () => {
    const { postId } = await approvedStoryPost()
    const held = newSummary()
    flagNext()
    await regenerate(postId, held)
    await runChecks(postId)

    await regenerate(postId, held)
    await runChecks(postId)

    await expect(status(postId)).resolves.toBe('in_review')
  })

  it('keeps a story held for unavailable automation in review through a recovery job', async () => {
    const postId = await storyPost()
    await regenerate(postId, newSummary())
    const version = await ensureCurrentPostModerationVersion(postId)
    await processSpamDetection(version.id)
    await recordPostModerationDisposition({
      versionId: version.id,
      source: 'openai_omni',
      disposition: 'incomplete',
      reasonCode: 'automation_unavailable',
    })
    await checkPostClearance(postId)
    await expect(status(postId)).resolves.toBe('in_review')

    // No force: the incomplete check makes processStoryPost take its recovery path.
    await processStoryPost({ data: { post_id: postId } } as Job<StoryPostJobData>)
    await runChecks(postId)

    await expect(status(postId)).resolves.toBe('in_review')
  })

  it.each(['rejected', 'in_review', 'pending'] as const)(
    'leaves a story staff marked %s as it is when the summary comes back unchanged',
    async decision => {
      const { postId, summary } = await approvedStoryPost()
      await updateClearanceStatus(postId, decision, staff.id, 'staff_or_user', {
        reasonCode: `staff_${decision}`,
        platformOverride: true,
      })
      const before = await getTestCurrentPostClearance(postId)

      await regenerate(postId, summary)
      await runChecks(postId)

      expect(await getTestCurrentPostClearance(postId)).toEqual(before)
    },
  )

  it('decides a checked story that an earlier run left pending, and is safe to repeat', async () => {
    const { postId, summary } = await approvedStoryPost()
    // A reset with no regeneration behind it: stored results pass, but no job is left to run.
    await resetPostClearance(postId, null)
    const sweep = await reconcilePostModerationWork(undefined, [postId])
    expect(sweep).toMatchObject({ due: [], exhausted_post_ids: [] })

    await regenerate(postId, summary)
    const approved = await getTestCurrentPostClearance(postId)
    expect(approved?.clearance_status).toBe('approved')
    await regenerate(postId, summary)

    expect(await getTestCurrentPostClearance(postId)).toEqual(approved)
    expect((await getPostByAny(postId))?.ai_summary_markdown).toBe(summary)
  })
})
