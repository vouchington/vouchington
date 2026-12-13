import { describe, expect, it, vi } from 'vitest'
import { collectKeysetPages, drainBatchedWrite } from './bounded-reads.mts'

describe('copyright-notices bounded-reads helpers', () => {
  it('collectKeysetPages advances cursor across full pages until a short page', async () => {
    const pages = [[{ id: 'a' }, { id: 'b' }], [{ id: 'c' }, { id: 'd' }], [{ id: 'e' }]]
    const fetchPage = vi
      .fn<(after: { id: string } | null, limit: number) => Promise<{ id: string }[]>>()
      .mockResolvedValueOnce(pages[0]!)
      .mockResolvedValueOnce(pages[1]!)
      .mockResolvedValueOnce(pages[2]!)
    const rows = await collectKeysetPages(2, fetchPage)
    expect(fetchPage.mock.calls).toEqual([
      [null, 2],
      [{ id: 'b' }, 2],
      [{ id: 'd' }, 2],
    ])
    expect(rows).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }])
  })

  it('drainBatchedWrite repeats until a batch updates fewer rows than batchSize', async () => {
    const counts = [2, 2, 1]
    let calls = 0
    const total = await drainBatchedWrite(2, async limit => {
      expect(limit).toBe(2)
      return counts[calls++] ?? 0
    })
    expect(calls).toBe(3)
    expect(total).toBe(5)
  })
})
