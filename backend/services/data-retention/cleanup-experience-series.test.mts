import { describe, expect, it } from 'vitest'
import { beginTransaction } from '@data-stores/psql'
import { v7 as uuidv7 } from 'uuid'
import sql from 'sql-template-strings'
import { createTestUserWithAge, insertTestExperience } from '@voucha/test-helpers'
import { cleanupExperienceSeriesPage } from './cleanup-experience-series.mts'

describe('empty experience series cleanup', () => {
  it('bounds inspected rows even when the first series still has a member', async () => {
    const author = await createTestUserWithAge(0)
    const prefix = uuidv7({ msecs: Date.now() - 1_000 }).slice(0, -1)
    const from = `${prefix}0`
    const live = `${prefix}1`
    const empty = `${prefix}2`
    const end = `${prefix}3`
    await using query = await beginTransaction()
    await query(
      sql`/* seedSeriesCleanupRoots */ INSERT INTO retained_post_identities (id) VALUES (${live}), (${empty})`,
    )
    await query(sql`/* seedSeriesCleanup */
    INSERT INTO experience_series (id, author_user_id, is_anonymous)
    VALUES (${live}, ${author.id}, false), (${empty}, ${author.id}, false)
  `)
    const postId = await insertTestExperience(
      {
        title: 'Experience series member',
        slug: `series-member-${live}`,
        createdById: author.id,
      },
      { query },
    )
    await query(sql`/* attachSeriesCleanupFixture */
    UPDATE posts SET experience_series_id = ${live} WHERE id = ${postId}
  `)

    const page = { query, batchSize: 1, sweepEnd: end }
    const first = await cleanupExperienceSeriesPage({ ...page, afterId: from })
    expect(first).toEqual({ scanned: 1, deleted: 0, last_id: live })
    const second = await cleanupExperienceSeriesPage({ ...page, afterId: first.last_id })
    expect(second).toEqual({ scanned: 1, deleted: 1, last_id: empty })

    await query(
      sql`/* deleteSeriesCleanupFixture */ UPDATE posts SET deleted_at = NOW() WHERE id = ${postId}`,
    )
    expect(await cleanupExperienceSeriesPage({ ...page, afterId: from })).toEqual({
      scanned: 1,
      deleted: 1,
      last_id: live,
    })
  })
})
