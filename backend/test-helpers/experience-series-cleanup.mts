import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { createTestUserWithAge } from './entities/users-direct.mts'
import { insertTestExperience } from './entities/experiences.mts'

/** Build one live series and one empty series in a fixture-owned, rollback-only transaction. */
export async function seedExperienceSeriesCleanup() {
  const author = await createTestUserWithAge(0)
  const prefix = uuidv7({ msecs: Date.now() - 1_000 }).slice(0, -1)
  const from = `${prefix}0`
  const live = `${prefix}1`
  const empty = `${prefix}2`
  const end = `${prefix}3`
  const query = await beginTransaction()
  try {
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

    return {
      query,
      from,
      live,
      empty,
      end,
      async addInterestsToEmptySeries() {
        const otherMember = await createTestUserWithAge(0)
        await query(sql`/* seedSeriesCleanupFollows */
          INSERT INTO relation__user__follow__experience_series (subject_id, object_id)
          VALUES (${author.id}, ${empty}), (${otherMember.id}, ${empty})
        `)
        await query(sql`/* seedSeriesCleanupSubscriptions */
          INSERT INTO relation__user__subscribe__experience_series (subject_id, object_id)
          VALUES (${author.id}, ${empty}), (${otherMember.id}, ${empty})
        `)
      },
      async deleteMember() {
        await query(
          sql`/* deleteSeriesCleanupFixture */ UPDATE posts SET deleted_at = NOW() WHERE id = ${postId}`,
        )
      },
      async [Symbol.asyncDispose]() {
        await query[Symbol.asyncDispose]()
      },
    }
  } catch (err) {
    await query[Symbol.asyncDispose]()
    throw err
  }
}
