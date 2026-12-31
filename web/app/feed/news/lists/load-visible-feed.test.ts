import { describe, expect, it, vi } from 'vitest'
import { loadVisibleFeed } from './load-visible-feed'

describe('followed feed continuation', () => {
  it('scans no more than the explicit request window and resumes at its last cursor', async () => {
    const fetchPage = async (after = '0') => ({
      results: after === '6' ? ['visible'] : [],
      page_info: { has_next_page: after !== '6', end_cursor: String(Number(after) + 1) },
    })
    const load = vi.fn<typeof fetchPage>(fetchPage)
    const paused = await loadVisibleFeed(load, undefined, 5)
    expect(load).toHaveBeenCalledTimes(5)
    expect(paused.page_info).toEqual({ has_next_page: true, end_cursor: '5' })
    expect((await loadVisibleFeed(load, paused.page_info.end_cursor, 2)).results).toEqual([
      'visible',
    ])
    expect(load).toHaveBeenCalledTimes(7)
    const bounded = await loadVisibleFeed(load, undefined, 1)
    expect(bounded.page_info.end_cursor).toBe('1')
    expect(load).toHaveBeenCalledTimes(8)
  })
})
