import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadVisibleFeed } from './load-visible-feed'

describe('followed feed continuation', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('resumes at the last scanned cursor after four automatic follow-ups', async () => {
    vi.stubEnv('READER_EMPTY_PAGE_LIMIT', '5')
    const fetchPage = async (after = '0') => ({
      results: after === '6' ? ['visible'] : [],
      page_info: { has_next_page: after !== '6', end_cursor: String(Number(after) + 1) },
    })
    const load = vi.fn<typeof fetchPage>(fetchPage)
    const paused = await loadVisibleFeed(load)
    expect(load).toHaveBeenCalledTimes(5)
    expect(paused.page_info).toEqual({ has_next_page: true, end_cursor: '5' })
    expect((await loadVisibleFeed(load, paused.page_info.end_cursor)).results).toEqual(['visible'])
    expect(load).toHaveBeenCalledTimes(7)
    vi.stubEnv('READER_EMPTY_PAGE_LIMIT', '1')
    expect((await loadVisibleFeed(load)).page_info.end_cursor).toBe('1')
    expect(load).toHaveBeenCalledTimes(8)
  })
})
