import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  addDummyEmbeddingToRssFeedItem,
  insertTestRssFeedDirect,
  insertTestStory,
  makeRandomEmbedding,
  overrideDynamicConfigFieldsForTest,
  setTestItemStoryId,
} from '@voucha/test-helpers'
import { searchRssFeedItemsBySemantic } from './search-semantic.mts'
import { upsertRssFeedItems } from './upsert.mts'
import { rssFeedItemsWorkConfig, SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT } from './work-limits.mts'

function makeOrthogonalUnitVector(base: readonly number[]): number[] {
  const candidate = makeRandomEmbedding()
  const dot = candidate.reduce((sum, value, index) => sum + value * (base[index] ?? 0), 0)
  const orthogonal = candidate.map((value, index) => value - dot * (base[index] ?? 0))
  const norm = Math.hypot(...orthogonal)
  return orthogonal.map(value => value / norm)
}

function makeEmbeddingAtDistance(
  base: readonly number[],
  orthogonal: readonly number[],
  cosineDistance: number,
): number[] {
  const cos = 1 - cosineDistance
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos))
  return base.map((value, index) => cos * value + sin * (orthogonal[index] ?? 0))
}

function makeRankedNearEmbedding(
  base: readonly number[],
  orthogonal: readonly number[],
  rank: number,
): number[] {
  const theta = 0.05 * (rank + 1)
  return makeEmbeddingAtDistance(base, orthogonal, 1 - Math.cos(theta))
}

async function seedRankedItems(
  feedId: string,
  baseEmbedding: readonly number[],
  count: number,
  tag: string,
): Promise<string[]> {
  const orthogonal = makeOrthogonalUnitVector(baseEmbedding)
  const items = await upsertRssFeedItems(
    feedId,
    Array.from({ length: count }, (_, index) => ({
      link: `https://example.com/${tag}-${index}-${randomUUID()}`,
      guid: `${tag}-${index}-${randomUUID()}`,
      title: `Semantic window ${tag} ${index}`,
      pubDate: new Date(2025, 0, index + 1).toISOString(),
    })),
  )
  await Promise.all(
    items.map((item, index) =>
      addDummyEmbeddingToRssFeedItem(item.id, {
        embedding: makeRankedNearEmbedding(baseEmbedding, orthogonal, index),
      }),
    ),
  )
  return items.map(item => item.id)
}

describe('unscoped semantic RSS candidate window', () => {
  it('ends pagination when the candidate budget leaves a short final page', async () => {
    const restore = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      semantic_rss_item_candidate_limit: 3,
    })
    try {
      const feed = await insertTestRssFeedDirect({})
      const queryEmbedding = makeRandomEmbedding()
      const ids = await seedRankedItems(feed.id, queryEmbedding, 4, 'cap')
      const dependencies = { getCachedSearchEmbedding: async () => queryEmbedding }
      const query = `cap-page-${randomUUID()}`

      const page1 = await searchRssFeedItemsBySemantic({
        semantic_search_query: query,
        limit: 2,
        dependencies,
      })
      expect(page1.results.map(item => item.id)).toEqual(ids.slice(0, 2))
      expect(page1.page_info.has_next_page).toBe(true)
      expect(page1.page_info.end_cursor).toEqual(expect.any(String))

      const page2 = await searchRssFeedItemsBySemantic({
        semantic_search_query: query,
        limit: 2,
        after: page1.page_info.end_cursor ?? undefined,
        dependencies,
      })
      expect(page2.results.map(item => item.id)).toEqual([ids[2]])
      expect(page2.page_info.has_next_page).toBe(false)
      expect(page2.page_info.end_cursor).toBeNull()
    } finally {
      restore()
    }
  })

  it('pages into a farther cluster when the closest articles share one story', async () => {
    const feed = await insertTestRssFeedDirect({})
    const queryEmbedding = makeRandomEmbedding()
    const ids = await seedRankedItems(feed.id, queryEmbedding, 5, 'story-clusters')
    const orthogonal = makeOrthogonalUnitVector(queryEmbedding)
    const story = await insertTestStory({})
    await Promise.all(ids.slice(0, 3).map(id => setTestItemStoryId(id, story.id)))
    await Promise.all(
      ids.slice(3).map((id, index) =>
        addDummyEmbeddingToRssFeedItem(id, {
          embedding: makeEmbeddingAtDistance(queryEmbedding, orthogonal, 0.4 + 0.1 * index),
        }),
      ),
    )

    const options = {
      semantic_search_query: `story-clusters-${randomUUID()}`,
      limit: 2,
      dependencies: { getCachedSearchEmbedding: async () => queryEmbedding },
    }
    // Scale both defaults to a small fixture: the old 200-row budget reaches two of
    // the three articles in the leading story, while the new 500-row budget reaches both clusters.
    const restore = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      semantic_rss_item_candidate_limit: Math.floor(SEMANTIC_RSS_ITEM_CANDIDATE_LIMIT / 100),
    })
    try {
      const first = await searchRssFeedItemsBySemantic(options)
      expect(first.results.map(item => item.id)).toEqual([ids[0], ids[3]])
      expect(first.page_info.has_next_page).toBe(true)
      expect(first.page_info.end_cursor).toEqual(expect.any(String))

      const last = await searchRssFeedItemsBySemantic({
        ...options,
        after: first.page_info.end_cursor ?? undefined,
      })
      expect(last.results.map(item => item.id)).toEqual([ids[4]])
      expect(last.page_info.has_next_page).toBe(false)
      expect(last.page_info.end_cursor).toBeNull()
    } finally {
      restore()
    }
  })

  it('excludes items beyond the 0.75 distance cutoff inside the k-nearest prefix', async () => {
    const restore = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      semantic_rss_item_candidate_limit: 3,
    })
    try {
      const feed = await insertTestRssFeedDirect({})
      const queryEmbedding = makeRandomEmbedding()
      const orthogonal = makeOrthogonalUnitVector(queryEmbedding)
      const distances = [0.05, 0.1, 0.78, 0.79]
      const items = await upsertRssFeedItems(
        feed.id,
        distances.map((_, index) => ({
          link: `https://example.com/cutoff-${index}-${randomUUID()}`,
          guid: `cutoff-${index}-${randomUUID()}`,
          title: `Semantic cutoff ${index}`,
          pubDate: new Date(2025, 0, index + 1).toISOString(),
        })),
      )
      await Promise.all(
        items.map((item, index) =>
          addDummyEmbeddingToRssFeedItem(item.id, {
            embedding: makeEmbeddingAtDistance(queryEmbedding, orthogonal, distances[index]!),
          }),
        ),
      )
      const [nearFirst, nearSecond, beyondCutoff, beyondCutoffInStory] = items.map(item => item.id)
      const story = await insertTestStory({})
      await setTestItemStoryId(beyondCutoffInStory!, story.id)
      const dependencies = { getCachedSearchEmbedding: async () => queryEmbedding }

      const all = await searchRssFeedItemsBySemantic({
        semantic_search_query: `cutoff-all-${randomUUID()}`,
        limit: 10,
        dependencies,
      })
      expect(all.results.map(item => item.id)).toEqual([nearFirst, nearSecond])
      expect(all.results.map(item => item.id)).not.toContain(beyondCutoff)
      expect(all.results.map(item => item.id)).not.toContain(beyondCutoffInStory)
      expect(all.page_info.has_next_page).toBe(false)
      expect(all.page_info.end_cursor).toBeNull()

      const exactPage = await searchRssFeedItemsBySemantic({
        semantic_search_query: `cutoff-exact-${randomUUID()}`,
        limit: 2,
        dependencies,
      })
      expect(exactPage.results.map(item => item.id)).toEqual([nearFirst, nearSecond])
      expect(exactPage.page_info.has_next_page).toBe(false)
      expect(exactPage.page_info.end_cursor).toBeNull()
    } finally {
      restore()
    }
  })

  it('leaves feed-scoped search uncapped', async () => {
    const restore = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      semantic_rss_item_candidate_limit: 1,
    })
    try {
      const feed = await insertTestRssFeedDirect({})
      const queryEmbedding = makeRandomEmbedding()
      const ids = await seedRankedItems(feed.id, queryEmbedding, 3, 'feed-scope')

      const scoped = await searchRssFeedItemsBySemantic({
        semantic_search_query: `feed-scope-${randomUUID()}`,
        rss_feed_ids: [feed.id],
        limit: 10,
        dependencies: { getCachedSearchEmbedding: async () => queryEmbedding },
      })
      expect(scoped.results.map(item => item.id)).toEqual(ids)
    } finally {
      restore()
    }
  })
})
