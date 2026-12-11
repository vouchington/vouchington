import type { QueryOptions } from '@data-stores/psql/types'
import { write } from '@data-stores/psql'
import type { HashtagSource } from './hashtag-occurrences.mts'

export type ExistingHashtagSource = {
  contributor_user_id: string
  source: HashtagSource
  topic_alias_id: string
  authored_token: string
}

export type PostHashtagSource = {
  aliasId: string
  contributorId: string
  source: HashtagSource
  authored: string
}

export function getExistingExplicitHashtags(sources: ExistingHashtagSource[]): string[] {
  const hashtags: string[] = []
  for (const source of sources) {
    if (source.source === 'explicit') hashtags.push(source.authored_token)
  }
  return hashtags
}

export async function getExistingHashtagSources(
  postId: string,
  options: QueryOptions,
): Promise<ExistingHashtagSource[]> {
  const { rows } = await write<ExistingHashtagSource>(
    `/* getExistingHashtagSources */
      -- no-mistakes-bound postgres-bounded-statements rows<=60: Post validation enforces MAX_MANUAL_TAGS = 20. The unique (post_id, topic_alias_id, source) key allows one row for each of the three source kinds per alias.
      SELECT contributor_user_id, source, topic_alias_id, authored_token
      FROM post_topic_alias_sources
      WHERE post_id = $1`,
    [postId],
    options,
  )
  return rows
}

export async function replacePostHashtagSources(
  postId: string,
  sources: PostHashtagSource[],
  options: QueryOptions,
): Promise<void> {
  const aliasIds = sources.map(source => source.aliasId)
  const sourceKinds = sources.map(source => source.source)
  const deleteRemoved = write<{
    id: string
    topic_alias_id: string
    contributor_user_id: string
  }>(
    `/* syncPostHashtagCategoriesInTransaction.clearSources */
      -- no-mistakes-disable-next-line postgres-bounded-statements -- complete-set write scoped by post_topic_alias_sources_post_id_topic_alias_id_source_key; a LIMIT would leave stale rows. MAX_MANUAL_TAGS = 20 and the three unique source kinds give up to 60 rows per post.
      DELETE FROM post_topic_alias_sources previous
      WHERE previous.post_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM unnest($2::uuid[], $3::post_topic_alias_source_types[]) current(topic_alias_id, source)
          WHERE current.topic_alias_id = previous.topic_alias_id AND current.source = previous.source
        )
      RETURNING id, topic_alias_id, contributor_user_id`,
    [postId, aliasIds, sourceKinds],
    options,
  )
  if (sources.length === 0) {
    await deleteRemoved
    return
  }
  const { rows: removed } = await deleteRemoved
  const removedByAge = removed.toSorted((left, right) => left.id.localeCompare(right.id))
  const sourceIds = sources.map(source => {
    const previous = removedByAge.findIndex(
      row =>
        row.topic_alias_id === source.aliasId && row.contributor_user_id === source.contributorId,
    )
    // Transfer the timestamp to a surviving source while the hashtag remains attached.
    return previous < 0 ? null : removedByAge.splice(previous, 1)[0]!.id
  })
  await write(
    `/* syncPostHashtagCategoriesInTransaction.insertSources */
      INSERT INTO post_topic_alias_sources (post_id, topic_alias_id, contributor_user_id, source, authored_token, id)
      SELECT $1, topic_alias_id, contributor_user_id, source, authored_token, COALESCE(id, uuidv7())
      FROM unnest($2::uuid[], $3::uuid[], $4::post_topic_alias_source_types[], $5::text[], $6::uuid[]) AS input(
        topic_alias_id,
        contributor_user_id,
        source,
        authored_token,
        id
      )
      ORDER BY topic_alias_id ASC NULLS LAST, source ASC NULLS LAST
      ON CONFLICT (post_id, topic_alias_id, source) DO UPDATE SET
        id = CASE WHEN post_topic_alias_sources.contributor_user_id = EXCLUDED.contributor_user_id
          THEN LEAST(post_topic_alias_sources.id, EXCLUDED.id)
          ELSE post_topic_alias_sources.id
        END,
        contributor_user_id = EXCLUDED.contributor_user_id,
        authored_token = EXCLUDED.authored_token
      WHERE (post_topic_alias_sources.contributor_user_id, post_topic_alias_sources.authored_token)
        IS DISTINCT FROM (EXCLUDED.contributor_user_id, EXCLUDED.authored_token)
        OR (post_topic_alias_sources.contributor_user_id = EXCLUDED.contributor_user_id
          AND EXCLUDED.id < post_topic_alias_sources.id)`,
    [
      postId,
      aliasIds,
      sources.map(source => source.contributorId),
      sourceKinds,
      sources.map(source => source.authored),
      sourceIds,
    ],
    options,
  )
}
