import { read, write } from '@data-stores/psql'
import { readKeysetPages } from '@data-stores/psql/keyset-pages'
import sql from 'sql-template-strings'

/** Sorts before every UUID, so the first page and a later page are one statement. */
const BEFORE_FIRST_ID = '00000000-0000-0000-0000-000000000000'

/**
 * Every row of one entity filter source, ordered by an immutable unique id. Each page's query
 * finishes before the page is yielded, so no connection is held while its keys are written.
 *
 * Sources whose unique values can move to another row (topics, users, communities) are read from
 * the primary: a lagging replica's later page can miss a moved value under both its old and new
 * owner, while the add that followed the move went only to the filters that then existed.
 */
export function readAllBloomKeyPages<Row extends { id: string }>(
  batchSize: number,
  readPage: (afterId: string, limit: number) => Promise<Row[]>,
): AsyncIterable<Row[]> {
  return readKeysetPages<Row>({
    batchSize,
    // A rebuild is complete: a row cap would mark a partial filter ready.
    maxRows: Number.POSITIVE_INFINITY,
    readPage: (after, limit) => readPage(after?.id ?? BEFORE_FIRST_ID, limit),
  })
}

export async function readPostBloomKeyPage(afterId: string, limit: number) {
  const { rows } = await read<{ id: string }>(sql`/* readPostBloomKeyPage */
    SELECT id FROM posts
    WHERE deleted_at IS NULL AND id > ${afterId}::uuid
    ORDER BY id LIMIT ${limit}
  `)
  return rows
}

export async function readPostSlugBloomKeyPage(afterId: string, limit: number) {
  const { rows } = await read<{ id: string; slug: string }>(sql`/* readPostSlugBloomKeyPage */
    SELECT id, slug FROM post_slugs
    WHERE id > ${afterId}::uuid
    ORDER BY id LIMIT ${limit}
  `)
  return rows
}

export async function readTopicBloomKeyPage(afterId: string, limit: number) {
  const { rows } = await write<{ id: string; slug: string; name: string }>(
    sql`/* readTopicBloomKeyPage */
      SELECT id, slug, name FROM topics
      WHERE deleted_at IS NULL AND merged_into_topic_id IS NULL AND id > ${afterId}::uuid
      ORDER BY id LIMIT ${limit}
    `,
  )
  return rows
}

type MergedTopicKeys = { id: string; name: string; merged_into_topic_id: string }

/** `readAllBloomKeyPages` for merged topics, which are walked by destination and then id. */
export function readAllMergedTopicBloomKeyPages(
  batchSize: number,
): AsyncIterable<MergedTopicKeys[]> {
  return readKeysetPages<MergedTopicKeys>({
    batchSize,
    maxRows: Number.POSITIVE_INFINITY,
    readPage: (after, limit) =>
      readMergedTopicBloomKeyPage(
        after?.merged_into_topic_id ?? BEFORE_FIRST_ID,
        after?.id ?? BEFORE_FIRST_ID,
        limit,
      ),
  })
}

/**
 * One page in `idx_topics__merged_into_topic_id__id` order; by id alone, every page would sort
 * all the merged topics. The pair cannot change once set: a topic is merged once, and one that
 * others were merged into cannot be merged.
 */
export async function readMergedTopicBloomKeyPage(
  afterDestinationId: string,
  afterId: string,
  limit: number,
) {
  const { rows } = await write<MergedTopicKeys>(sql`/* readMergedTopicBloomKeyPage */
    SELECT source_topic.id, source_topic.name, source_topic.merged_into_topic_id
    -- no-mistakes-disable-next-line postgres-required-predicates: Read merged sources to resolve merged-topic redirects to active destinations.
    FROM topics source_topic
    JOIN topics destination_topic ON destination_topic.id = source_topic.merged_into_topic_id
    WHERE source_topic.deleted_at IS NULL
      AND source_topic.merged_into_topic_id IS NOT NULL
      AND destination_topic.deleted_at IS NULL
      AND destination_topic.merged_into_topic_id IS NULL
      AND (source_topic.merged_into_topic_id, source_topic.id)
        > (${afterDestinationId}::uuid, ${afterId}::uuid)
    ORDER BY source_topic.merged_into_topic_id, source_topic.id LIMIT ${limit}
  `)
  return rows
}

export async function readTopicAliasBloomKeyPage(afterId: string, limit: number) {
  const { rows } = await write<{ id: string; alias: string }>(sql`/* readTopicAliasBloomKeyPage */
    SELECT id, alias FROM topic_aliases
    WHERE id > ${afterId}::uuid
    ORDER BY id LIMIT ${limit}
  `)
  return rows
}

export async function readUserBloomKeyPage(afterId: string, limit: number) {
  const { rows } = await write<{ id: string; username: string | null }>(
    sql`/* readUserBloomKeyPage */
      SELECT id, username FROM users
      WHERE deleted_at IS NULL AND id > ${afterId}::uuid
      ORDER BY id LIMIT ${limit}
    `,
  )
  return rows
}

export async function readCommunityBloomKeyPage(afterId: string, limit: number) {
  const { rows } = await write<{ id: string; slug: string }>(sql`/* readCommunityBloomKeyPage */
    SELECT id, slug FROM communities
    WHERE deleted_at IS NULL AND id > ${afterId}::uuid
    ORDER BY id LIMIT ${limit}
  `)
  return rows
}

export async function readRssFeedItemBloomKeyPage(afterId: string, limit: number) {
  const { rows } = await read<{ id: string }>(sql`/* readRssFeedItemBloomKeyPage */
    SELECT id FROM rss_feed_items
    WHERE deleted_at IS NULL AND id > ${afterId}::uuid
    ORDER BY id LIMIT ${limit}
  `)
  return rows
}
