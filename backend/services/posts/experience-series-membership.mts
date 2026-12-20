import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'

// Only membership is viewer independent. Keep member eligibility, ordering and the five-row
// window together in readExperienceSeries, including for a mix of cached and uncached anchors.
export const getExperienceSeriesMembership =
  caches.experience_series_membership.cacheGetByAnyBatch<{ inSeries: boolean }>(async ids => {
    const { rows } = await write<{ id: string }>(
      `/* getExperienceSeriesMembership */
       SELECT id FROM posts
       WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL AND experience_series_id IS NOT NULL`,
      [ids],
    )
    const members = new Set(rows.map(row => row.id))
    return ids.map(id => ({ inSeries: members.has(id) }))
  })
