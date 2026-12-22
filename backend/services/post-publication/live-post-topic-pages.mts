import { write } from '@data-stores/psql'
import { getPostPublicationWorkLimit } from './work-limits.mts'

const directTopicSources = [
  { family: 'post_data_topics', table: 'post_experience_topics' },
  { family: 'post_review_topics', table: 'post_review_topic_ratings' },
] as const

export const LIVE_POST_TOPIC_FAMILIES = [
  ...directTopicSources.map(source => source.family),
  'post_topic_relations',
  'post_alias_relations',
  'post_alias_sources',
] as const
export type LivePostTopicFamily = (typeof LIVE_POST_TOPIC_FAMILIES)[number]

type TopicRow = { cursor: string; topic_id: string | null }

/** One indexed source page for the post's current topic identities. */
export async function listLivePostTopicPage(
  postId: string,
  family: LivePostTopicFamily,
  after: string | null,
): Promise<{ topicIds: string[]; cursor: string | null }> {
  const limit = getPostPublicationWorkLimit('capture_batch_size')
  let rows: TopicRow[]
  if (family === 'post_alias_sources') {
    const [aliasId, source] = after ? (JSON.parse(after) as [string, string]) : [null, null]
    const result = await write<{ alias_id: string; source: string; topic_id: string | null }>(
      `/* listLivePostTopicPage:aliasSources */
      SELECT authored.topic_alias_id AS alias_id, authored.source,
        alias.topic_id
      FROM post_topic_alias_sources authored
      LEFT JOIN topic_aliases alias ON alias.id = authored.topic_alias_id
      WHERE authored.post_id = $1::uuid
        AND (authored.topic_alias_id, authored.source) >
          (COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid),
            $3::post_topic_alias_source_types)
      ORDER BY authored.topic_alias_id, authored.source LIMIT $4`,
      [postId, aliasId, source, limit],
    )
    rows = result.rows.map(row => ({
      cursor: JSON.stringify([row.alias_id, row.source]),
      topic_id: row.topic_id,
    }))
  } else if (family === 'post_topic_relations' || family === 'post_alias_relations') {
    // Page by the raw source key even when an alias has no topic to emit.
    const result = await write<TopicRow>(
      family === 'post_topic_relations'
        ? `/* listLivePostTopicPage:post_topic_relations */
      SELECT source.object_id::text AS cursor, source.object_id AS topic_id
      FROM relation__post__category__topic source
      WHERE source.subject_id = $1::uuid
        AND source.object_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND source.deleted_at IS NULL
      ORDER BY source.object_id LIMIT $3`
        : `/* listLivePostTopicPage:post_alias_relations */
      SELECT source.object_id::text AS cursor, alias.topic_id AS topic_id
      FROM relation__post__category__topic_alias source
      LEFT JOIN topic_aliases alias ON alias.id = source.object_id
      WHERE source.subject_id = $1::uuid
        AND source.object_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND source.deleted_at IS NULL AND source.votes_score_net > 0
      ORDER BY source.object_id LIMIT $3`,
      [postId, after, limit],
    )
    rows = result.rows
  } else {
    const source = directTopicSources.find(item => item.family === family)
    if (!source) throw new TypeError(`Unsupported live post topic family ${family}`)
    const result = await write<TopicRow>(
      `/* listLivePostTopicPage:${source.family} */
      SELECT source.topic_id::text AS cursor, source.topic_id AS topic_id
      FROM ${source.table} source
      WHERE source.post_id = $1::uuid
        AND source.topic_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY source.topic_id LIMIT $3`,
      [postId, after, limit],
    )
    rows = result.rows
  }
  return {
    topicIds: [...new Set(rows.flatMap(row => (row.topic_id ? [row.topic_id] : [])))],
    cursor: rows.length === limit ? rows.at(-1)!.cursor : null,
  }
}
