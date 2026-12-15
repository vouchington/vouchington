import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { ai_agents } from '@queues/ai-agents/queues'
import { relationLimitsConfig } from '@services/entity-relations/relation-limits-config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  getPostRelatedUrlIds,
  getPostRecoverySourceUrlIds,
} from '@services/posts/create/source-url-relation'
import { postsWorkConfig } from '@services/posts/work-limits'
import { getPostStoryByPostId } from '@services/stories/get-post-stories'
import {
  createTestUserDirect,
  insertTestPost,
  insertTestPostStory,
  insertTestStory,
  observeTestPostgresQueryPools,
} from '@voucha/test-helpers'
import { createEntityRelationWithElection } from '@voucha/test-helpers/entities/dispatch'
import { createTestUrlWithHostname, insertTestUrlDirect } from '@voucha/test-helpers/entities/urls'
import { recoverPostCreatedEffects } from '../post-created-recovery.mts'

describe('post-created recovery primary reads', () => {
  it('routes durable recovery queries exclusively through the write pool', async () => {
    const postId = randomUUID()
    const observed = await Promise.all([
      observeTestPostgresQueryPools('/* getPostRecoverySourceUrlIds */', () =>
        getPostRecoverySourceUrlIds(postId, { readOnly: false }),
      ),
      observeTestPostgresQueryPools('/* getPostStoryByPostId */', () =>
        getPostStoryByPostId(postId, { readOnly: false }),
      ),
    ])

    expect(observed.map(result => result.pools)).toEqual([['write'], ['write']])
  })

  it('uses only the immutable creation source URL for recovery', async () => {
    const user = await createTestUserDirect()
    const sourceUrl = await insertTestUrlDirect(
      null,
      `https://post-recovery-${randomUUID()}.example.com/source`,
    )
    const relatedUrl = await insertTestUrlDirect(
      null,
      `https://post-recovery-${randomUUID()}.example.com/related`,
    )
    if (!sourceUrl || !relatedUrl) throw new Error('Test URL insertion failed')

    const postWithoutSource = await insertTestPost({
      title: 'No creation source',
      slug: randomUUID(),
      createdById: user.id,
      markdown: '',
    })
    await createEntityRelationWithElection(postWithoutSource, relatedUrl.id, user.id, 1)
    await expect(getPostRecoverySourceUrlIds(postWithoutSource)).resolves.toEqual([])

    const postWithSource = await insertTestPost({
      title: 'Creation source',
      slug: randomUUID(),
      createdById: user.id,
      markdown: '',
      postType: 'link',
      urlId: sourceUrl.id,
      creationSourceUrlId: sourceUrl.id,
    })
    await createEntityRelationWithElection(postWithSource, relatedUrl.id, user.id, 1)
    await expect(getPostRecoverySourceUrlIds(postWithSource)).resolves.toEqual([sourceUrl.id])
  })

  it('recovers three retained links in two pages even when admission drops to one', async () => {
    const user = await createTestUserDirect()
    const postId = await insertTestPost({
      title: 'Retained story links',
      slug: randomUUID(),
      createdById: user.id,
      markdown: '',
      postType: 'story',
    })
    const first = await createTestUrlWithHostname()
    const second = await createTestUrlWithHostname()
    const third = await createTestUrlWithHostname()
    await createEntityRelationWithElection(postId, first, user.id, 1)
    await createEntityRelationWithElection(postId, second, user.id, 1)
    await createEntityRelationWithElection(postId, third, user.id, 1)

    await relationLimitsConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(relationLimitsConfig, { post_related_url: 1 }),
    )
    await postsWorkConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(postsWorkConfig, { recovery_related_url_page_size: 2 }),
    )
    const pageCompleted = vi.fn<() => void>()
    const { result, pools } = await observeTestPostgresQueryPools(
      '/* getPostRelatedUrlIds */',
      () => getPostRelatedUrlIds(postId, { readOnly: false }),
      pageCompleted,
    )
    expect(result.toSorted()).toEqual([first, second, third].toSorted())
    expect(pools).toEqual(['write'])
    expect(pageCompleted).toHaveBeenCalledTimes(2)
  })

  it('propagates a recovered story enqueue failure for checkpoint retry', async () => {
    const user = await createTestUserDirect()
    const story = await insertTestStory({ title: 'Recovery enqueue retry' })
    const postId = await insertTestPost({
      title: 'Recovery enqueue retry',
      slug: randomUUID(),
      createdById: user.id,
      markdown: '',
      postType: 'story',
    })
    await insertTestPostStory(postId, story.id, user.id)
    const enqueueError = new Error('story queue unavailable')
    const add = vi.spyOn(ai_agents, 'add').mockRejectedValue(enqueueError)
    onTestFinished(() => {
      vi.restoreAllMocks()
    })

    await expect(recoverPostCreatedEffects({ id: postId, post_type: 'story' })).rejects.toBe(
      enqueueError,
    )
    expect(add).toHaveBeenCalledWith(
      'story-post',
      { post_id: postId, force: undefined },
      expect.objectContaining({
        deduplication: { id: `story_post_agent_${postId}`, mode: 'simple' },
      }),
    )
  })

  it('does not enqueue story recovery without a committed story-post association', async () => {
    const user = await createTestUserDirect()
    const postId = await insertTestPost({
      title: 'Story without a post association',
      slug: randomUUID(),
      createdById: user.id,
      markdown: '',
      postType: 'story',
    })
    const unexpectedEnqueue = new Error('story-post recovery should not be admitted')
    let matchingAdmissions = 0
    const add = ai_agents.add
    const addSpy = vi
      .spyOn(ai_agents, 'add')
      .mockImplementation((...args: Parameters<typeof add>) => {
        const [name, data] = args
        if (name === 'story-post' && 'post_id' in data && data.post_id === postId) {
          matchingAdmissions += 1
          throw unexpectedEnqueue
        }
        return Reflect.apply(add, ai_agents, args)
      })

    try {
      await expect(getPostStoryByPostId(postId, { readOnly: false })).resolves.toBeNull()
      await expect(
        recoverPostCreatedEffects({ id: postId, post_type: 'story' }),
      ).resolves.toBeUndefined()
      expect(matchingAdmissions).toBe(0)
    } finally {
      addSpy.mockRestore()
    }
  })
})
