import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestPost } from '@voucha/test-helpers/entities/posts'
import getPostTool from './get-post.mts'

describe('get_post reference handling', () => {
  it('returns the same post error for a hidden post and a missing id', async () => {
    const viewer = await createTestUser()
    const owner = await createTestUser()
    const suffix = crypto.randomUUID().slice(0, 8)
    const hidden = await insertTestPost({
      title: `Hidden ${suffix}`,
      slug: `hidden-${suffix}`,
      createdById: owner.id,
      markdown: 'hidden',
      privacy: 'private',
      broadcast: 'followers',
    })
    const read = getPostTool.function(viewer)
    const hiddenResult = await read({ post_id: hidden })
    const missingResult = await read({ post_id: crypto.randomUUID() })
    expect(hiddenResult).toEqual({ success: false, error: 'Post not found' })
    expect(missingResult).toEqual(hiddenResult)
  })
})
