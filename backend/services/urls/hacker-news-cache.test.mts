import { primaryCacheValkeyClient } from '@data-stores/valkey/clients'
import { describe, expect, it, vi } from 'vitest'
import { createTestUrlWithHostname, insertHackerNewsReferencesForTest } from '@voucha/test-helpers'
import { withCapturedTestQueries } from '@voucha/test-helpers/query-capture'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { getHackerNewsLookupTargets } from './hacker-news-lookup-state.mts'
import { getHackerNewsDetailsByEntity } from './hacker-news-references.mts'
import { getHackerNewsTotalsByUrlIds } from './hacker-news-references-read.mts'
import { replaceHackerNewsReferences } from './hacker-news-references-write.mts'
import { setCanonicalUrl } from './set-canonical.mts'

describe('cached Hacker News references', () => {
  it('bypasses warm roots and state when the generation read fails', async () => {
    const id = await createTestUrlWithHostname()
    await getHackerNewsLookupTargets([id])
    using get = vi
      .spyOn(primaryCacheValkeyClient, 'get')
      .mockRejectedValueOnce(new Error('generation unavailable'))
    const { result, queries } = await withCapturedTestQueries(() =>
      getHackerNewsLookupTargets([id]),
    )
    expect(get).toHaveBeenCalledWith('hacker_news_roots:generation')
    expect(result[0]?.id).toBe(id)
    expect(queries).toHaveLength(2)
  })

  it('shares a warm lookup with details and sees a refresh without a presence change', async () => {
    const id = await createTestUrlWithHostname()
    const story = {
      hacker_news_item_id: 1,
      points: 10,
      reply_count: 0,
      posted_at: '2026-01-02T03:04:05.000Z',
    }
    await insertHackerNewsReferencesForTest({
      url_id: id,
      story_count: 1,
      comment_count: 0,
      stories: [story],
      comments: [],
    })
    const read = () => getHackerNewsDetailsByEntity({ post: [id] })
    expect((await settleCacheFills(read)).post?.stories).toEqual([story])
    const warm = await withCapturedTestQueries(async () => ({
      targets: await getHackerNewsLookupTargets([id]),
      detail: await read(),
    }))
    expect(warm.queries).toHaveLength(0)
    expect(warm.result.targets[0]?.looked_up_at).toBeInstanceOf(Date)
    expect(warm.result.detail.post?.story_count).toBe(1)
    await replaceHackerNewsReferences([
      {
        urlId: id,
        storyCount: 2,
        commentCount: 0,
        stories: [{ ...story, points: 15 }],
        comments: [],
      },
    ])
    expect((await read()).post).toMatchObject({ story_count: 2, stories: [{ points: 15 }] })
  })
  it('resolves a cached incoming alias again when the target moves', async () => {
    const [alias, first, last] = await Promise.all([
      createTestUrlWithHostname(),
      createTestUrlWithHostname(),
      createTestUrlWithHostname(),
    ])
    await setCanonicalUrl(alias, first)
    const read = () => getHackerNewsLookupTargets([alias])
    expect((await read())[0]?.id).toBe(first)
    await setCanonicalUrl(first, last)
    expect((await read())[0]?.id).toBe(last)
    expect((await getHackerNewsTotalsByUrlIds([alias])).size).toBe(0)
  })
})
