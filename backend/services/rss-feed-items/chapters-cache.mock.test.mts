import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSafeFetch } = vi.hoisted(() => ({ mockSafeFetch: vi.fn<VitestLooseMock>() }))

vi.mock<typeof import('ssrf-guard/node')>(import('ssrf-guard/node'), async importOriginal => ({
  ...(await importOriginal<typeof import('ssrf-guard/node')>()),
  safeFetch: mockSafeFetch,
}))

import { cacheValkeyClient } from '@data-stores/valkey/clients'
import * as generationStore from '@services/entity-cache/anonymous-cache-generation'
import { invalidateRssFeedItemsStrict } from '@services/entity-cache/invalidate-rss-feed-items'
import {
  createChapterItemFactory,
  CHAPTERS_URL,
  jsonResponse,
} from '@voucha/test-helpers/rss-chapters'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { getPodcastEpisodeChaptersById } from './chapters.mts'

describe('podcast chapter cache', () => {
  let makeItem: Awaited<ReturnType<typeof createChapterItemFactory>>

  beforeEach(async () => {
    makeItem = await createChapterItemFactory()
    mockSafeFetch.mockReset()
    // A legal purge in another test must not change the key between reads.
    vi.spyOn(generationStore, 'getAnonymousCacheGeneration').mockResolvedValue(randomUUID())
    return () => {
      vi.restoreAllMocks()
    }
  })

  it.each(['revised.json', 'Episode.json'])(
    'downloads chapters again when the path changes to %s',
    async path => {
      const guid = randomUUID()
      const id = await makeItem({ chapters_url: CHAPTERS_URL }, guid)
      const nextUrl = new URL(path, CHAPTERS_URL).href
      mockSafeFetch.mockImplementation(async (url: string) =>
        jsonResponse([{ startTime: 0, title: url === nextUrl ? 'Revised' : 'Original' }], url),
      )
      const read = () => getPodcastEpisodeChaptersById(id)
      const original = [expect.objectContaining({ title: 'Original' })]
      await expect(settleCacheFills(read)).resolves.toEqual(original)
      await expect(read()).resolves.toEqual(original)
      expect(mockSafeFetch).toHaveBeenCalledExactlyOnceWith(CHAPTERS_URL, expect.anything())

      expect(await makeItem({ chapters_url: nextUrl }, guid)).toBe(id)
      await invalidateRssFeedItemsStrict(id)
      await expect(read()).resolves.toEqual([expect.objectContaining({ title: 'Revised' })])
      expect(mockSafeFetch).toHaveBeenCalledTimes(2)
      expect(mockSafeFetch).toHaveBeenLastCalledWith(nextUrl, expect.anything())
    },
  )

  it('shares one download between simultaneous cold reads', async () => {
    const id = await makeItem({ chapters_url: CHAPTERS_URL })
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    mockSafeFetch.mockImplementation(async () => {
      started.resolve()
      await release.promise
      return jsonResponse([{ startTime: 0, title: 'Intro' }])
    })

    const secondLookup = Promise.withResolvers<void>()
    const reads = [getPodcastEpisodeChaptersById(id)]
    const deadline = setTimeout(() => {
      if (reads.length === 1) started.reject(new Error('First chapter download did not start'))
      else secondLookup.reject(new Error('Second chapter lookup did not finish'))
    }, 3000)
    try {
      await started.promise
      // Observe the actual cache response so the second read cannot become a warm hit.
      const invoke = cacheValkeyClient.invokeScript
      vi.spyOn(cacheValkeyClient, 'invokeScript').mockImplementation(async (...args) => {
        const result = await invoke.call(cacheValkeyClient, ...args)
        if (String(args[1]?.keys?.[0]).includes(':podcast_chapters:')) secondLookup.resolve()
        return result
      })
      reads.push(getPodcastEpisodeChaptersById(id))
      await secondLookup.promise
    } finally {
      clearTimeout(deadline)
      release.resolve()
      await Promise.allSettled(reads)
    }
    const chapters = [expect.objectContaining({ title: 'Intro' })]
    await expect(Promise.all(reads)).resolves.toEqual([chapters, chapters])
    expect(mockSafeFetch).toHaveBeenCalledOnce()
  })
})
