import { beginTransaction, read, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { createTestUserWithAge } from './entities/users-direct.mts'
import { insertTestExperience } from './entities/experiences.mts'

/** Build one live series and one empty series in a fixture-owned transaction. */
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
      async addInterests(seriesId = empty) {
        const otherMember = await createTestUserWithAge(0)
        await query(sql`/* seedSeriesCleanupFollows */
          INSERT INTO relation__user__follow__experience_series (subject_id, object_id)
          VALUES (${author.id}, ${seriesId}), (${otherMember.id}, ${seriesId})
        `)
        await query(sql`/* seedSeriesCleanupSubscriptions */
          INSERT INTO relation__user__subscribe__experience_series (subject_id, object_id)
          VALUES (${author.id}, ${seriesId}), (${otherMember.id}, ${seriesId})
        `)
      },
      async attachFollowUp(append: TransactionQuery) {
        const followUp = await insertTestExperience(
          {
            title: 'Experience follow-up',
            slug: `series-follow-up-${live}`,
            createdById: author.id,
          },
          { query: append },
        )
        await append(sql`/* attachSeriesCleanupFollowUp */
          UPDATE posts SET experience_series_id = ${live} WHERE id = ${followUp}
        `)
      },
      async deleteMember(execute: TransactionQuery = query) {
        await execute(
          sql`/* deleteSeriesCleanupFixture */ UPDATE posts SET deleted_at = NOW() WHERE id = ${postId}`,
        )
      },
      async countLiveInterests() {
        const {
          rows: [counts],
        } = await read<{ follows: number; subscriptions: number }>(
          sql`
          /* countSeriesCleanupInterests */
          SELECT (
            SELECT count(*)::int FROM relation__user__follow__experience_series WHERE object_id = ${live}
          ) AS follows, (
            SELECT count(*)::int FROM relation__user__subscribe__experience_series WHERE object_id = ${live}
          ) AS subscriptions
        `,
          { readOnly: false },
        )
        return counts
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
