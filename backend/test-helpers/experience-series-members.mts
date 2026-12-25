import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { insertTestExperience } from './entities/experiences.mts'

export async function seedExperienceSeriesMembers(
  seriesId: string,
  authorId: string,
  count: number,
) {
  const ids = await Promise.all(
    Array.from({ length: count }, (_, index) =>
      insertTestExperience({
        title: `Series experience ${index + 2}`,
        slug: `series-${seriesId}-${index}`,
        createdById: authorId,
      }),
    ),
  )
  await write(sql`/* seedExperienceSeriesMembers */
    UPDATE posts SET experience_series_id = ${seriesId} WHERE id = ANY(${ids}::uuid[])
  `)
  return ids.toSorted()
}

/** A one-report series, for tests of the series itself that need no post creation. */
export async function seedExperienceSeries(authorId: string, title: string) {
  const id = await insertTestExperience({
    title,
    slug: `series-anchor-${randomUUID()}`,
    createdById: authorId,
  })
  await write(sql`/* seedExperienceSeries.series */
    INSERT INTO experience_series (id, author_user_id, is_anonymous) VALUES (${id}, ${authorId}, FALSE)
  `)
  await write(sql`/* seedExperienceSeries.anchor */
    UPDATE posts SET experience_series_id = ${id} WHERE id = ${id}
  `)
  return id
}
