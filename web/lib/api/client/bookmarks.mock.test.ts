import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bookmarkEntity, markRssItemsRead, PartialReadBatchError } from './bookmarks'
import { clientApi } from './instance'

const fetchBatch = vi.hoisted(() => vi.fn<typeof fetch>())
vi.mock(import('./auth-recovery-fetch'), () => ({ authRecoveryFetch: fetchBatch }))

function tooLarge(limit: string) {
  return new Response(null, { status: 422, headers: { 'X-Bookmark-Batch-Limit': limit } })
}

describe('bookmarkEntity', () => {
  it('carries the expected viewer on a deferred read PUT', async () => {
    const put = vi.spyOn(clientApi, 'put').mockResolvedValueOnce({})
    try {
      await bookmarkEntity('rss_feed_item', 'item', 'read', 'original-viewer')
      expect(put).toHaveBeenCalledExactlyOnceWith(
        '/api/v1/bookmarks/rss_feed_item/item/read',
        undefined,
        {
          headers: { 'X-Expected-Viewer-Id': 'original-viewer' },
        },
      )
    } finally {
      put.mockRestore()
    }
  })
})

describe('markRssItemsRead', () => {
  beforeEach(() => {
    fetchBatch.mockReset()
  })

  it('splits only the unsaved tail and keeps the original viewer on every request', async () => {
    fetchBatch
      .mockResolvedValueOnce(tooLarge('2'))
      .mockResolvedValueOnce(Response.json({ entity_ids: ['a'] }))
      .mockResolvedValueOnce(tooLarge('1'))
      .mockResolvedValueOnce(Response.json({ entity_ids: ['c'] }))
      .mockResolvedValueOnce(Response.json({ entity_ids: ['d'] }))
    const ids = ['a', 'b', 'c', 'd']
    await expect(markRssItemsRead(ids, 'viewer')).resolves.toEqual(['a', 'c', 'd'])
    expect(
      fetchBatch.mock.calls.map(([, init]) => {
        expect(init?.headers).toMatchObject({ 'X-Expected-Viewer-Id': 'viewer' })
        if (typeof init?.body !== 'string') throw new Error('Expected a JSON body')
        return JSON.parse(init.body).entity_ids
      }),
    ).toEqual([ids, ['a', 'b'], ['c', 'd'], ['c'], ['d']])
  })

  it('reports confirmed writes if the viewer changes mid-batch', async () => {
    fetchBatch
      .mockResolvedValueOnce(tooLarge('1'))
      .mockResolvedValueOnce(Response.json({ entity_ids: ['a'] }))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
    const write = markRssItemsRead(['a', 'b', 'c'], 'viewer')
    await expect(write).rejects.toBeInstanceOf(PartialReadBatchError)
    await expect(write).rejects.toMatchObject({ savedIds: ['a'] })
    expect(fetchBatch).toHaveBeenCalledTimes(3)
  })

  it.each(['', '0', '2', '1.5'])('rejects an unusable limit %s without replay', async limit => {
    fetchBatch.mockResolvedValueOnce(tooLarge(limit))
    await expect(markRssItemsRead(['a', 'b'], 'viewer')).rejects.toThrow('422')
    expect(fetchBatch).toHaveBeenCalledTimes(1)
  })
})
