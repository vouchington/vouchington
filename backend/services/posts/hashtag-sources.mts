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
      SELECT contributor_user_id, source, topic_alias_id, authored_token
      -- no-mistakes-disable-next-line postgres-bounded-statements -- Post validation enforces MAX_MANUAL_TAGS = 20. The unique (post_id, topic_alias_id, source) key and three allowed sources give up to 60 rows per post. An edit reads every row to preserve explicit hashtags and attribution.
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
  await write(
    `/* syncPostHashtagCategoriesInTransaction.clearSources */
      -- no-mistakes-disable-next-line postgres-bounded-statements -- complete-set write scoped by post_topic_alias_sources_post_id_topic_alias_id_source_key; a LIMIT would leave stale rows. MAX_MANUAL_TAGS = 20 and the three unique source kinds give up to 60 rows per post.
      DELETE FROM post_topic_alias_sources WHERE post_id = $1`,
    [postId],
    options,
  )
  if (sources.length === 0) return
  await write(
    `/* syncPostHashtagCategoriesInTransaction.insertSources */
      INSERT INTO post_topic_alias_sources (post_id, topic_alias_id, contributor_user_id, source, authored_token)
      SELECT $1, topic_alias_id, contributor_user_id, source, authored_token
      FROM unnest($2::uuid[], $3::uuid[], $4::post_topic_alias_source_types[], $5::text[]) AS input(
        topic_alias_id,
        contributor_user_id,
        source,
        authored_token
      )`,
    [
      postId,
      sources.map(source => source.aliasId),
      sources.map(source => source.contributorId),
      sources.map(source => source.source),
      sources.map(source => source.authored),
    ],
    options,
  )
}
