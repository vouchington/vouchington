import { getRssSnapshotLegalGeneration } from '@services/entity-cache/rss-snapshot-generation'
import { write } from '@data-stores/psql'
import { createSearchCache } from '@services/entity-cache/search-cache'
import sql from 'sql-template-strings'
import type { Post } from './types.mts'
import { postFromView, type PostViewRow } from '@data-stores/psql/post-view-row'

/** Eligibility and content are read in one database snapshot; hits never recheck publication. */
const getSnapshotsCached = createSearchCache(
  'rss_public_post_snapshots_anon:v2',
  async ({ postIds }: { postIds: string[]; legalGeneration: string }): Promise<Post[]> => {
    if (postIds.length === 0) return []
    // Primary reads prevent a lagging replica from resurrecting content after legal eviction.
    // Restrict both projections to this batch so eligibility cannot scan the post history.
    const { rows } = await write<PostViewRow>(sql`/* getPublicRssPostSnapshots */
      SELECT snapshot.*
      FROM view_posts snapshot
      JOIN view_public_post_eligibility eligibility ON eligibility.post_id = snapshot.id
      WHERE snapshot.id = ANY(${postIds}::uuid[])
        AND eligibility.post_id = ANY(${postIds}::uuid[])
      ORDER BY array_position(${postIds}::uuid[], snapshot.id)
    `)
    return rows.map(postFromView)
  },
)

export async function getPublicRssPostSnapshotsCached(options: {
  postIds: string[]
}): Promise<Post[]> {
  const legalGeneration = await getRssSnapshotLegalGeneration()
  return getSnapshotsCached({ ...options, legalGeneration })
}
