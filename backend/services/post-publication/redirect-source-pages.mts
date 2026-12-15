import type { QueryExecutor } from '@data-stores/psql'

export async function listTopicRedirectSourcesPage(
  query: QueryExecutor,
  destinationId: string,
  afterTopicId: string | null,
  limit: number,
) {
  const { rows } = await query<{ id: string; slug: string }>(
    // no-mistakes-disable-next-line postgres-required-predicates: cache eviction needs every redirect source, including deleted topics whose IDs and slugs may still be cached
    `/* listTopicRedirectSourcesPage */ SELECT id, slug FROM topics
      WHERE merged_into_topic_id = $1::uuid
        AND id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY id LIMIT $3::integer`,
    [destinationId, afterTopicId, limit],
  )
  return { rows, cursor: rows.length === limit ? rows.at(-1)!.id : null }
}
