import {
  beginTransaction,
  HNSW_SEARCH_DEFAULT_SETTINGS,
  read,
  type TransactionQuery,
} from '@data-stores/psql'
import { searchTopicsByPostEmbedding } from '@services/topics/tools/by-post-embedding'
import { searchTopicsByRssFeedItemEmbedding } from '@services/topics/tools/by-rss-feed-item-embedding'
import { toolsSearchTopicsByEmbedding } from '@services/topics/tools/semantic'
import { createHash } from 'node:crypto'
import { TOOLS_SEMANTIC_INACTIVE_ANCHOR_TOPIC_COUNT } from '../plan-custom/tools-semantic-topic.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedPostId, seedTopicId, seedUser } from '../run-support.mts'

const TOOLS_SEMANTIC_TOPIC_EMBEDDING = [1, 0, ...Array<number>(1534).fill(0)]

async function withInactiveTopicsAtAnchor(
  tag: string,
  anchorEmbeddingSql: string,
  run: (inactiveTopicIds: readonly string[], transaction: TransactionQuery) => Promise<void>,
): Promise<void> {
  const deletedHash = createHash('sha256').update(`explain-deleted-${tag}`).digest()
  const mergedHash = createHash('sha256').update(`explain-merged-${tag}`).digest()
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{ id: string }>(
    `/* seedInactiveAnchorTopics */
     INSERT INTO topics (
       name,
       slug,
       gemini_embedding_2_content_sha256,
       gemini_embedding_2_embedding,
       created_via,
       deleted_at,
       merged_into_topic_id,
       merged_at,
       merged_by_id
     )
     VALUES
       (
         $1,
         $2,
         $3,
         $4::halfvec(1536),
         'system',
         NOW(),
         NULL,
         NULL,
         NULL
       ),
       (
         $5,
         $6,
         $7,
         $4::halfvec(1536),
         'system',
         NULL,
         $8::uuid,
         NOW(),
         $9::uuid
       )
     RETURNING id`,
    [
      `Explain Deleted Anchor Topic ${tag}`,
      `explain-deleted-anchor-topic-${tag}`,
      deletedHash,
      anchorEmbeddingSql,
      `Explain Merged Anchor Topic ${tag}`,
      `explain-merged-anchor-topic-${tag}`,
      mergedHash,
      seedTopicId,
      seedUser.id,
    ],
  )
  const inactiveIds = rows.map(row => row.id)
  if (inactiveIds.length !== TOOLS_SEMANTIC_INACTIVE_ANCHOR_TOPIC_COUNT) {
    throw new Error(
      `Expected ${TOOLS_SEMANTIC_INACTIVE_ANCHOR_TOPIC_COUNT} inactive anchor topics, seeded ${inactiveIds.length}`,
    )
  }
  await run(inactiveIds, transaction)
}

export async function runToolsSemanticTopicSearchScenario(): Promise<void> {
  registerScenarioContract('tools-topic-search-semantic', {
    expectations: [{ kind: 'custom', name: 'toolsSemanticTopic' }],
  })
  await runAndCapture(
    'tools-topic-search-semantic',
    async () => {
      const results = await toolsSearchTopicsByEmbedding(TOOLS_SEMANTIC_TOPIC_EMBEDDING, 25)
      if (results.length !== 25) {
        throw new Error(`Expected 25 semantic topic tool results, got ${results.length}`)
      }
    },
    undefined,
    'toolsSearchTopicsSemantic',
    { localSettings: HNSW_SEARCH_DEFAULT_SETTINGS },
  )

  const { rows: postRows } = await read<{ embedding: string }>(
    `/* readSeedPostAnchorEmbedding */
     SELECT gemini_embedding_2_embedding::text AS embedding
     FROM posts
     WHERE id = $1::uuid
       AND gemini_embedding_2_embedding IS NOT NULL
     LIMIT 1`,
    [seedPostId],
  )
  const postAnchorEmbedding = postRows[0]?.embedding
  if (!postAnchorEmbedding) {
    throw new Error(
      'Expected seeded post anchor embedding for tools-topic-search-by-post-embedding',
    )
  }

  registerScenarioContract('tools-topic-search-by-post-embedding', {
    expectations: [
      { kind: 'custom', name: 'toolsSemanticTopic' },
      { kind: 'maxProcessedRows', relation: 'posts', max: 1 },
    ],
  })
  await withInactiveTopicsAtAnchor(
    'post',
    postAnchorEmbedding,
    async (inactiveIds, transaction) => {
      await runAndCapture(
        'tools-topic-search-by-post-embedding',
        async () => {
          const results = await searchTopicsByPostEmbedding(seedPostId, 25, transaction)
          if (results.length !== 25) {
            throw new Error(`Expected 25 post-embedding topic tool results, got ${results.length}`)
          }
          if (results.some(row => inactiveIds.includes(row.id))) {
            throw new Error('Inactive near-anchor topics must be filtered inside semantic_nearest')
          }
        },
        undefined,
        'searchTopicsByPostEmbedding',
        { localSettings: HNSW_SEARCH_DEFAULT_SETTINGS, transaction },
      )
    },
  )

  const { rows } = await read<{ id: string; embedding: string }>(
    `/* readSeedSemanticRssFeedItemId */
     SELECT items.id, items.gemini_embedding_2_embedding::text AS embedding
     FROM rss_feed_items items
     JOIN rss_feed_item_guids ids ON ids.id = items.id
     WHERE ids.guid LIKE 'seed-item-guid-%'
       AND items.gemini_embedding_2_embedding IS NOT NULL
     ORDER BY items.id
     LIMIT 1`,
  )
  const seedRssFeedItemId = rows[0]?.id
  const rssAnchorEmbedding = rows[0]?.embedding
  if (!seedRssFeedItemId || !rssAnchorEmbedding) {
    throw new Error(
      'Expected seeded embedded RSS feed item for tools-topic-search-by-rss-feed-item-embedding',
    )
  }

  registerScenarioContract('tools-topic-search-by-rss-feed-item-embedding', {
    expectations: [
      { kind: 'custom', name: 'toolsSemanticTopic' },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 1 },
    ],
  })
  await withInactiveTopicsAtAnchor('rss', rssAnchorEmbedding, async (inactiveIds, transaction) => {
    await runAndCapture(
      'tools-topic-search-by-rss-feed-item-embedding',
      async () => {
        const results = await searchTopicsByRssFeedItemEmbedding(seedRssFeedItemId, 25, transaction)
        if (results.length !== 25) {
          throw new Error(
            `Expected 25 RSS-item-embedding topic tool results, got ${results.length}`,
          )
        }
        if (results.some(row => inactiveIds.includes(row.id))) {
          throw new Error('Inactive near-anchor topics must be filtered inside semantic_nearest')
        }
      },
      undefined,
      'searchTopicsByRssFeedItemEmbedding',
      { localSettings: HNSW_SEARCH_DEFAULT_SETTINGS, transaction },
    )
  })
}
