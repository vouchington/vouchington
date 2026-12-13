import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { getTestUrlCanonicalId } from '@voucha/test-helpers/entities/urls'
import { hackerNewsReferenceConfig } from './hacker-news-reference-limits.mts'
import { describe, expect, it } from 'vitest'
import {
  createTestUrlWithHostname,
  getHackerNewsRowVersionsForTest,
  hasHackerNewsLookupForTest,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { hackerNewsWorkConfig } from './hacker-news-work-limits.mts'
import {
  getHackerNewsItemsByUrlIds,
  getHackerNewsTotalsByUrlIds,
} from './hacker-news-references-read.mts'
import { replaceHackerNewsReferences } from './hacker-news-references-write.mts'
import { setCanonicalUrl } from './set-canonical.mts'

const story = (id: number, points = 1) => ({
  hacker_news_item_id: id,
  points,
  reply_count: 2,
  posted_at: '2026-01-02T03:04:05.000Z',
})
const comment = (id: number) => ({
  hacker_news_item_id: id,
  parent_story_item_id: 1,
  posted_at: '2026-01-02T03:04:05.000Z',
})

describe('replaceHackerNewsReferences', () => {
  it('removes all earlier rows when the runtime insertion cap decreases', async () => {
    const urlId = await createTestUrlWithHostname()
    await replaceHackerNewsReferences([
      {
        urlId,
        storyCount: 25,
        commentCount: 25,
        stories: Array.from({ length: 25 }, (_, i) => story(i + 1)),
        comments: Array.from({ length: 25 }, (_, i) => comment(i + 1)),
      },
    ])
    const restore = overrideDynamicConfigFieldsForTest(hackerNewsReferenceConfig, {
      stories_per_url: 1,
      comments_per_url: 1,
    })
    try {
      await replaceHackerNewsReferences([
        { urlId, storyCount: 1, commentCount: 1, stories: [story(99)], comments: [comment(199)] },
      ])
    } finally {
      restore()
    }
    const items = (await getHackerNewsItemsByUrlIds([urlId])).get(urlId)!
    expect(items.stories.map(row => row.hacker_news_item_id)).toEqual([99])
    expect(items.comments.map(row => row.hacker_news_item_id)).toEqual([199])
  })
  it('keeps totals beyond the 25-per-kind caps, replaces stale items and records zero hits', async () => {
    const [urlId, emptyId] = await Promise.all([
      createTestUrlWithHostname(),
      createTestUrlWithHostname(),
    ])
    const stories = Array.from({ length: 51 }, (_, i) => story(i + 1))
    const comments = Array.from({ length: 51 }, (_, i) => comment(i + 1))
    await replaceHackerNewsReferences([
      { urlId, storyCount: 51, commentCount: 51, stories, comments },
      { urlId: emptyId, storyCount: 0, commentCount: 0, stories: [], comments: [] },
    ])
    const totals = await getHackerNewsTotalsByUrlIds([urlId, emptyId])
    expect(totals.get(urlId)).toEqual({
      canonical_url_id: urlId,
      story_count: 51,
      comment_count: 51,
    })
    expect(await hasHackerNewsLookupForTest(emptyId)).toBe(true)
    const capped = (await getHackerNewsItemsByUrlIds([urlId])).get(urlId)!
    expect(capped.stories).toHaveLength(25)
    expect(capped.comments).toHaveLength(25)

    const versions = await getHackerNewsRowVersionsForTest(urlId)
    await replaceHackerNewsReferences([
      { urlId, storyCount: 51, commentCount: 51, stories, comments },
    ])
    expect(await getHackerNewsRowVersionsForTest(urlId)).toEqual(versions)

    await replaceHackerNewsReferences([
      { urlId, storyCount: 1, commentCount: 0, stories: [story(2, 9)], comments: [] },
    ])
    const replaced = (await getHackerNewsItemsByUrlIds([urlId])).get(urlId)!
    expect(replaced.stories).toEqual([story(2, 9)])
    expect(replaced.comments).toEqual([])
  })

  it('serializes concurrent refreshes into a complete snapshot', async () => {
    const urlId = await createTestUrlWithHostname()
    await Promise.all([
      replaceHackerNewsReferences([
        { urlId, storyCount: 1, commentCount: 0, stories: [story(101)], comments: [] },
      ]),
      replaceHackerNewsReferences([
        { urlId, storyCount: 0, commentCount: 1, stories: [], comments: [comment(102)] },
      ]),
    ])
    const totals = (await getHackerNewsTotalsByUrlIds([urlId])).get(urlId)!
    const items = (await getHackerNewsItemsByUrlIds([urlId])).get(urlId)!
    expect([items.stories.length, items.comments.length]).toEqual([
      totals.story_count,
      totals.comment_count,
    ])
  })

  it('ignores a URL that became noncanonical before the refresh', async () => {
    const [urlId, canonicalId] = await Promise.all([
      createTestUrlWithHostname(),
      createTestUrlWithHostname(),
    ])
    await replaceHackerNewsReferences([
      { urlId: canonicalId, storyCount: 1, commentCount: 0, stories: [story(1)], comments: [] },
    ])
    await setCanonicalUrl(urlId, canonicalId)
    await replaceHackerNewsReferences([
      { urlId, storyCount: 2, commentCount: 0, stories: [story(2), story(3)], comments: [] },
    ])
    expect(await hasHackerNewsLookupForTest(urlId)).toBe(false)
    expect((await getHackerNewsTotalsByUrlIds([urlId])).get(urlId)).toEqual({
      canonical_url_id: canonicalId,
      story_count: 1,
      comment_count: 0,
    })
  })

  it('commits bounded chunks independently', async () => {
    const ids = (
      await Promise.all([createTestUrlWithHostname(), createTestUrlWithHostname()])
    ).toSorted()
    const restore = overrideDynamicConfigFieldsForTest(hackerNewsWorkConfig, {
      write_batch_size: 1,
    })
    try {
      await expect(
        replaceHackerNewsReferences([
          { urlId: ids[0]!, storyCount: 1, commentCount: 0, stories: [story(1)], comments: [] },
          { urlId: ids[1]!, storyCount: -1, commentCount: 0, stories: [], comments: [] },
        ]),
      ).rejects.toThrow(/story_count|check constraint/)
      expect(await hasHackerNewsLookupForTest(ids[0]!)).toBe(true)
      expect(await hasHackerNewsLookupForTest(ids[1]!)).toBe(false)
    } finally {
      restore()
    }
  })

  it.each(['refresh', 'rewrite'])(
    'removes all alias rows when the %s commits first',
    async first => {
      const [urlId, canonicalId] = await Promise.all([
        createTestUrlWithHostname(),
        createTestUrlWithHostname(),
      ])
      const refresh = () =>
        replaceHackerNewsReferences([
          { urlId, storyCount: 1, commentCount: 1, stories: [story(1)], comments: [comment(2)] },
        ])
      const rewrite = async () => {
        expect(await setCanonicalUrl(urlId, canonicalId)).toBe(canonicalId)
      }
      // The refresh FK takes a key share on the URL. Start the second writer
      // before the first commits so its statement snapshot misses the change.
      let pending: Promise<void> | undefined
      const restore = afterPostgresTransactionQueryForTest(
        first === 'refresh' ? 'upsertHackerNewsComments' : 'DELETE FROM url_hacker_news_comments',
        values =>
          Array.isArray(values[0]) ? values[0].includes(urlId) : String(values[0]).includes(urlId),
        async holder => {
          pending = first === 'refresh' ? rewrite() : refresh()
          await waitForBlockedTestWriters(
            holder,
            first === 'refresh' ? '/* setCanonicalUrl */' : '/* upsertHackerNewsTotals */',
            1,
          )
        },
      )
      try {
        if (first === 'refresh') await refresh()
        else await rewrite()
      } finally {
        restore()
        await pending
      }
      expect(pending).toBeDefined()
      expect(await getTestUrlCanonicalId(urlId)).toBe(canonicalId)
      expect(await hasHackerNewsLookupForTest(urlId)).toBe(false)
      expect(await getHackerNewsRowVersionsForTest(urlId)).toEqual([])
    },
  )
})
