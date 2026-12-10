import { describe, expect, it } from 'vitest'
import sql from 'sql-template-strings'
import { read } from '@data-stores/psql'
import { createTestUser } from '@voucha/test-helpers'
import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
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
    const { rows } = await read<{ changes: Record<string, unknown> }>(
      sql`/* readExperienceRevisionForTest */ SELECT changes FROM post_revisions
        WHERE post_id = ${postId} AND revision_type = 'update'`,
    )

    expect(rows).toHaveLength(1)
    expect(rows[0]?.changes).toEqual({
      experience_template_key: { before: 'credit_card', after: 'bank_account' },
    })

    await createUpdatePostRevision(
      { ...post, experience_template_key: 'bank_account' },
      change,
      user.id,
      {},
    )
    const { rows: unchangedRows } = await read<{ count: string }>(
      sql`/* countExperienceRevisionsForTest */ SELECT count(*)::text AS count
        FROM post_revisions WHERE post_id = ${postId} AND revision_type = 'update'`,
    )
    expect(unchangedRows[0]?.count).toBe('1')
  })
})
