import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type ExportTopic = {
  name: string
  slug: string
  topic_type: string
}

/** Reads every row before returning, so no connection is held while the response is written. */
export async function readUserTopicsForExport(
  currentUserId: string,
  maxItems: number,
): Promise<ExportTopic[]> {
  const query = sql`/* exportUserTopics */
      SELECT
        t.name,
        t.slug,
        t.topic_type
      -- no-mistakes-disable-next-line postgres-required-predicates: merge moves followed-topic object_id to the destination, so a follow stays in the export while a merge is still running.
      FROM relation__user__follow__topic r
      JOIN topics t ON t.id = r.object_id
      WHERE r.subject_id = ${currentUserId}
        AND r.deleted_at IS NULL
        AND t.deleted_at IS NULL
      ORDER BY t.name ASC, t.id ASC
      LIMIT ${maxItems}
    `
  const { rows } = await read<ExportTopic>(query)
  return rows
}

export function* streamUserTopicsAsJsonArray(topics: Iterable<ExportTopic>): Generator<string> {
  let separator = ''
  yield '['
  for (const topic of topics) {
    yield `${separator}${JSON.stringify(topic)}`
    separator = ','
  }
  yield ']'
}

export async function userTopicExportExceedsLimit(
  currentUserId: string,
  maxItems: number,
): Promise<boolean> {
  const { rows } = await read<{ count: number }>(sql`/* userTopicExportExceedsLimit */
    SELECT COUNT(*)::int AS count
    FROM relation__user__follow__topic r
    JOIN topics t ON t.id = r.object_id
    WHERE r.subject_id = ${currentUserId}
      AND r.deleted_at IS NULL
      AND t.deleted_at IS NULL
      AND t.merged_into_topic_id IS NULL
  `)
  return rows[0]!.count > maxItems
}
