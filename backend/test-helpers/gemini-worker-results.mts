import { randomUUID } from 'node:crypto'
import { read, write } from '@data-stores/psql'
import { createTopicEmbeddingContent } from '@voucha/types/entities/topic'
import { insertTestTopic, createTestUser } from './index.mts'
import { createTestRssFeed } from './rss-feed-create.mts'
import { createStoryClusteringItem } from './data-stores/psql/classifier-runs/story-clustering-fixture.mts'
import { insertTestImageWithSha256 } from './entities/images-insert.mts'

const PREFIXES = {
  topics: 'topic',
  posts: 'post',
  rss_feed_items: 'rss_feed_item',
  crawl_chunks: 'crawl_chunk',
  images: 'image',
} as const
export type WorkerResultJobType = keyof typeof PREFIXES

export function describeWorkerResultEntity(
  jobType: WorkerResultJobType,
  rowId: string,
): WorkerResultEntity {
  const id = jobType === 'crawl_chunks' ? `${rowId}-0` : rowId
  return { jobType, rowId, id, key: `${PREFIXES[jobType]}:${id}` }
}

export interface WorkerResultEntity {
  jobType: WorkerResultJobType
  rowId: string
  id: string
  key: string
}

export async function createWorkerResultEntity(
  jobType: Exclude<WorkerResultJobType, 'posts' | 'crawl_chunks'>,
): Promise<WorkerResultEntity> {
  let rowId: string
  if (jobType === 'topics') {
    const user = await createTestUser()
    const name = `Worker topic ${randomUUID()}`
    const { content_sha256 } = createTopicEmbeddingContent({ name, aliases: [], markdown: '' })
    rowId = await insertTestTopic({
      name,
      slug: `worker-topic-${randomUUID()}`,
      createdById: user.id,
      embeddingSha256: `\\x${content_sha256.toString('hex')}`,
    })
  } else if (jobType === 'rss_feed_items') {
    const feed = await createTestRssFeed({})
    rowId = (await createStoryClusteringItem({ feedId: feed.id })).itemId
  } else {
    const user = await createTestUser()
    rowId = (await insertTestImageWithSha256(user.id)).id
  }
  return describeWorkerResultEntity(jobType, rowId)
}

export async function readWorkerResultEntity(entity: WorkerResultEntity) {
  const table = entity.jobType
  const { rows } = await read<{
    hash: Buffer
    input_hash: Buffer | null
    embedding: Float32Array | null
    created_at: Date | null
  }>(
    table === 'images'
      ? `/* readWorkerResultEntity */
       SELECT sha_256 AS hash, sha_256 AS input_hash,
              gemini_embedding_2_embedding AS embedding, gemini_embedding_2_embedding_created_at AS created_at
       FROM images WHERE id = $1`
      : table === 'crawl_chunks'
        ? `/* readWorkerResultEntity */
       SELECT gemini_embedding_2_content_sha256 AS hash, gemini_embedding_2_input_sha256 AS input_hash,
              gemini_embedding_2_embedding AS embedding, gemini_embedding_2_embedding_created_at AS created_at
       FROM crawl_chunks WHERE crawl_id = $1 AND order_index = 0`
        : table === 'posts'
          ? `/* readWorkerResultEntity */
       SELECT gemini_embedding_2_content_sha256 AS hash, gemini_embedding_2_input_sha256 AS input_hash,
              gemini_embedding_2_embedding AS embedding, gemini_embedding_2_embedding_created_at AS created_at
       FROM posts WHERE id = $1`
          : table === 'topics'
            ? `/* readWorkerResultEntity */
       SELECT gemini_embedding_2_content_sha256 AS hash, gemini_embedding_2_input_sha256 AS input_hash,
              gemini_embedding_2_embedding AS embedding, gemini_embedding_2_embedding_created_at AS created_at
       FROM topics WHERE id = $1`
            : `/* readWorkerResultEntity */
       SELECT gemini_embedding_2_content_sha256 AS hash, gemini_embedding_2_input_sha256 AS input_hash,
              gemini_embedding_2_embedding AS embedding, gemini_embedding_2_embedding_created_at AS created_at
       FROM rss_feed_items WHERE id = $1`,
    [entity.rowId],
  )
  if (!rows[0]) throw new Error('Missing owned worker-result entity')
  return rows[0]
}

export async function insertWorkerResultMembership(
  batchId: string,
  entity: WorkerResultEntity,
  nextEligibleAt: Date | null = null,
) {
  const type = entity.jobType
  await write(
    `/* insertWorkerResultMembership */ INSERT INTO gemini_embedding_batch_entities
     (batch_id, entity_type, crawl_id, crawl_order_index, topic_id, post_id, rss_feed_item_id, image_id,
      next_eligible_at, failed_ingestion_attempts)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      batchId,
      type,
      type === 'crawl_chunks' ? entity.rowId : null,
      type === 'crawl_chunks' ? 0 : null,
      type === 'topics' ? entity.rowId : null,
      type === 'posts' ? entity.rowId : null,
      type === 'rss_feed_items' ? entity.rowId : null,
      type === 'images' ? entity.rowId : null,
      nextEligibleAt,
      nextEligibleAt ? 1 : 0,
    ],
  )
}

export async function getWorkerResultBackoff(batchId: string, imageId: string) {
  const { rows } = await read<{ failed_ingestion_attempts: number; delay_hours: number | null }>(
    `/* getWorkerResultBackoff */
    SELECT member.failed_ingestion_attempts,
      (EXTRACT(EPOCH FROM (member.next_eligible_at - batch.failed_at)) / 3600)::int AS delay_hours
    FROM gemini_embedding_batch_entities member
    JOIN gemini_embedding_batches batch ON batch.id = member.batch_id
    WHERE member.batch_id = $1 AND member.image_id = $2`,
    [batchId, imageId],
  )
  return rows[0]
}
