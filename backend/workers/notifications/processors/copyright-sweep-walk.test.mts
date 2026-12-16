import { describe, expect, it, vi } from 'vitest'
import { walkCopyrightSweep } from './copyright-sweep-walk.mts'

describe('copyright sweep walk', () => {
  it('stops at the page cap and resumes its saved cursor while retaining item errors', async () => {
    const limits = { batchSize: 1, maxBatches: 1 }
    const search = vi.fn<Parameters<typeof walkCopyrightSweep>[0]>(async request => {
      return {
        results: [request.after ? 'tail' : 'head'],
        page_info: {
          start_cursor: null,
          end_cursor: request.after ? null : 'head-cursor',
          has_next_page: !request.after,
        },
      }
    })
    const failure = new Error('head needs retry')
    const settle = vi.fn<Parameters<typeof walkCopyrightSweep>[1]>(async ids => {
      return { errors: ids.includes('head') ? [failure] : [], enqueued: 0 }
    })
    const first = await walkCopyrightSweep(search, settle, { limits })
    expect(first).toEqual({ errors: [failure], enqueued: 0, after: 'head-cursor' })
    await expect(
      walkCopyrightSweep(search, settle, { limits, after: first.after }),
    ).resolves.toEqual({ errors: [], enqueued: 0 })
    expect(search.mock.calls.map(([request]) => request)).toEqual([
      { limit: 1 },
      { after: 'head-cursor', limit: 1 },
    ])
    expect(settle.mock.calls.flatMap(([ids]) => ids)).toEqual(['head', 'tail'])
  })
})
