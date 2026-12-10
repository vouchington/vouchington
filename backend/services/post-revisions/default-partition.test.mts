import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestPost } from '@voucha/test-helpers'
import { readTestPostRevisionChild } from '@voucha/test-helpers/entities/post-revisions'
import { createPostRevision } from './index.mts'

describe('post revision storage', () => {
  it('routes a new revision to the default child', async () => {
    const user = await createTestUser({ administrator: true })
    const suffix = crypto.randomUUID()
    const postId = await insertTestPost({
      title: `Post revision ${suffix}`,
      slug: `default-revision-${suffix}`,
      createdById: user.id,
      markdown: 'Current post',
    })
    const revision = await createPostRevision(
      postId,
      'update',
      { title: { before: 'Before', after: 'After' } },
      user.id,
    )
    expect(await readTestPostRevisionChild(revision.id)).toBe('post_revisions_default')
  })
})
