import { HNSW_SEARCH_DEFAULT_SETTINGS, read } from '@data-stores/psql'
import { searchTopicsByPostEmbedding } from '@services/topics/tools/by-post-embedding'
import { searchTopicsByRssFeedItemEmbedding } from '@services/topics/tools/by-rss-feed-item-embedding'
import { toolsSearchTopicsByEmbedding } from '@services/topics/tools/semantic'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedPostId } from '../run-support.mts'

const TOOLS_SEMANTIC_TOPIC_EMBEDDING = [1, 0, ...Array<number>(1022).fill(0)]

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

  registerScenarioContract('tools-topic-search-by-post-embedding', {
    expectations: [
      { kind: 'custom', name: 'toolsSemanticTopic' },
      { kind: 'maxProcessedRows', relation: 'posts', max: 1 },
    ],
  })
  await runAndCapture(
    'tools-topic-search-by-post-embedding',
    async () => {
      const results = await searchTopicsByPostEmbedding(seedPostId, 25)
      if (results.length !== 25) {
        throw new Error(`Expected 25 post-embedding topic tool results, got ${results.length}`)
      }
    },
    undefined,
    'searchTopicsByPostEmbedding',
    { localSettings: HNSW_SEARCH_DEFAULT_SETTINGS },
  )

  const { rows } = await read<{ id: string }>(
    `/* readSeedSemanticRssFeedItemId */
     SELECT items.id
     FROM rss_feed_items items
     JOIN rss_feed_item_guids ids ON ids.id = items.id
     WHERE ids.guid LIKE 'seed-item-guid-%'
       AND items.bedrock_nova_multimodal_v1_embedding IS NOT NULL
     ORDER BY items.id
     LIMIT 1`,
  )
  const seedRssFeedItemId = rows[0]?.id
  if (!seedRssFeedItemId) {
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
  await runAndCapture(
    'tools-topic-search-by-rss-feed-item-embedding',
    async () => {
      const results = await searchTopicsByRssFeedItemEmbedding(seedRssFeedItemId, 25)
      if (results.length !== 25) {
        throw new Error(`Expected 25 RSS-item-embedding topic tool results, got ${results.length}`)
      }
    },
    undefined,
    'searchTopicsByRssFeedItemEmbedding',
    { localSettings: HNSW_SEARCH_DEFAULT_SETTINGS },
  )
}
