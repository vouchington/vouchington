import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { getPostUpdateRevisionChangesForTest } from '@voucha/test-helpers/entities/post-revisions'
import type { Post, UpdatePostChanges } from '../types.mts'
import { createUpdatePostRevision } from './revisions.mts'

describe('createUpdatePostRevision experience template changes', () => {
  it('records a changed template and skips a follow-up with the same value', async () => {
    const user = await createTestUser()
    const postId = await insertTestExperience({
      title: `Experience revision ${crypto.randomUUID()}`,
      slug: `experience-revision-${crypto.randomUUID()}`,
      createdById: user.id,
    })
    const post = { id: postId, experience_template_key: 'credit_card' } as unknown as Post
    const change = { experience_template_key: 'bank_account' } as UpdatePostChanges

    await createUpdatePostRevision(post, change, user.id, {})
    const expected = [{ experience_template_key: { before: 'credit_card', after: 'bank_account' } }]
    expect(await getPostUpdateRevisionChangesForTest(postId)).toEqual(expected)

    await createUpdatePostRevision(
      { ...post, experience_template_key: 'bank_account' },
      change,
      user.id,
      {},
    )
    expect(await getPostUpdateRevisionChangesForTest(postId)).toEqual(expected)
  })
})
