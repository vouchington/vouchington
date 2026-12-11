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
