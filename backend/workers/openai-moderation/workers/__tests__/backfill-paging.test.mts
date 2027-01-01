import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestPost, readAllQueueJobs } from '@voucha/test-helpers'
import { getTestPostModerationVersionOwners } from '@voucha/test-helpers/post-moderation-attempt-state'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { uuidAfter, uuidBefore } from '@voucha/test-helpers/uuid-before'
import {
  OPENAI_MODERATION_BACKFILL_POSTS_JOB,
  OPENAI_MODERATION_POST_JOB,
} from '@queues/background/enqueues/openai-moderation-jobs'
import { PRIORITY_DISPATCH } from '@queues/background/config'
import { background } from '@queues/background/queues'
import { openaiModerationWorkConfig } from '@services/openai-moderation/work-limits'
import { handleOpenAIModerationOmniSingleJob } from '../../processors/openai-moderation-omni-single.mts'

const PAGE_SIZE = 2

describe('openai moderation post backfill paging', () => {
  it('enqueues one bounded page per run, continues from its last id, and covers every post once', async () => {
    const restore = overrideDynamicConfigFieldsForTest(openaiModerationWorkConfig, {
      backfill_batch_size: PAGE_SIZE,
    })
    try {
      const creator = await createTestUser()
      // Consecutive ids, in a multiple of the page size: no other test's post can sort between
      // them, so every page this test reads holds only its own posts.
      const postIds: string[] = []
      while (postIds.length < PAGE_SIZE * 3) {
        const previousId = postIds.at(-1)
        postIds.push(
          await insertTestPost({
            ...(previousId && { id: uuidAfter(previousId) }),
            title: `OpenAI backfill paging ${randomUUID()}`,
            slug: `openai-backfill-paging-${randomUUID()}`,
            createdById: creator.id,
            markdown: 'Backfill paging body.',
            clearanceStatus: 'pending',
          }),
        )
      }
      let afterId = uuidBefore(postIds[0]!)

      for (let start = 0; start < postIds.length; start += PAGE_SIZE) {
        const expectedPage = postIds.slice(start, start + PAGE_SIZE)
        await background.obliterate({ force: true })
        const result = await handleOpenAIModerationOmniSingleJob({
          data: { afterId },
          name: OPENAI_MODERATION_BACKFILL_POSTS_JOB.name,
        } as Job<{ afterId: string }>)
        expect(result).toEqual({ enqueued: PAGE_SIZE, hasMore: true })

        const jobs = await readAllQueueJobs(background)
        const moderationJobs = jobs.filter(job => job.name === OPENAI_MODERATION_POST_JOB.name)
        const continuations = jobs.filter(
          job => job.name === OPENAI_MODERATION_BACKFILL_POSTS_JOB.name,
        )

        // Exactly one page of moderation jobs waits behind its dispatcher, one per post.
        expect(moderationJobs).toHaveLength(PAGE_SIZE)
        const owners = await getTestPostModerationVersionOwners(
          moderationJobs.map(job => (job.data as { versionId: string }).versionId),
        )
        expect(owners.map(owner => owner.post_id).toSorted()).toEqual(expectedPage)
        // The continuation ranks behind the page's tasks and carries the page's last post id.
        expect(continuations.map(job => job.data)).toEqual([{ afterId: expectedPage.at(-1) }])
        expect(continuations.map(job => job.opts.priority)).toEqual([PRIORITY_DISPATCH])
        afterId = (continuations[0]!.data as { afterId: string }).afterId
      }
    } finally {
      restore()
    }
  })
})
