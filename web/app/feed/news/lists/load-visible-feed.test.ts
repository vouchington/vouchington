import { describe, expect, it, vi } from 'vitest'
import { loadVisibleFeed } from './load-visible-feed'
import { listsPage } from '@/test-helpers/app/lists-feed'

describe('followed feed continuation', () => {
  it('scans no more than the explicit request window and resumes at its last cursor', async () => {
    const fetchPage = async (after = '0') =>
      listsPage(after === '6' ? ['visible'] : [], String(Number(after) + 1))
    const load = vi.fn<typeof fetchPage>(fetchPage)
    const paused = await loadVisibleFeed(load, undefined, 5, false)
    expect(load).toHaveBeenCalledTimes(5)
    expect(paused.page_info).toMatchObject({ has_next_page: true, end_cursor: '5' })
    expect(
      (await loadVisibleFeed(load, paused.page_info.end_cursor!, 2, false)).entries,
    ).toMatchObject([{ entity_id: 'visible' }])
    expect(load).toHaveBeenCalledTimes(7)
    const bounded = await loadVisibleFeed(load, undefined, 1, false)
    expect(bounded.page_info.end_cursor).toBe('1')
    expect(load).toHaveBeenCalledTimes(8)
  })
})
