import { describe, expect, it, beforeEach, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { createTranslator } from '@ts-shared/ui-messages'
import { MAX_CONSECUTIVE_EMPTY_PAGES } from '@/components/shared/use-consecutive-empty-pages'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import { RssFeedItemModalShell } from '../../rss-feed-item-modal-shell'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/i18n/use-translations'), () => ({
  useTranslations: () => createTranslator('en', enMessages),
}))

const mockNav = createNavMock()
vi.mock(import('../../rss-item-navigation-context'), () => ({
  useRssItemNavigation: () => mockNav,
}))

function createModal() {
  const loadMore = vi.fn<() => void>()
  const feedKey = Symbol('feed')
  const modal = (
    ids: string[],
    endCursor: string | null,
    loadingMore = false,
    resetKey = feedKey,
  ) => (
    <RssItemNavProvider
      orderedItemIds={ids}
      hasNextPage={endCursor !== null}
      endCursor={endCursor}
      resetKey={resetKey}
      loadingMore={loadingMore}
      onLoadMore={loadMore}
    >
      <RssFeedItemModalShell
        currentItemId='item-3'
        closeUrl='/news'
        title='Item'
      >
        <div>content</div>
      </RssFeedItemModalShell>
    </RssItemNavProvider>
  )
  return { modal, loadMore }
}

describe('RSS modal continuation', () => {
  beforeEach(() => {
    mockNav.reset()
    mockNav.setSearchParams('rss_item=item-3')
    mockNav.setPathname('/news')
  })

  it('advances after one Next action through an empty page', () => {
    const { modal, loadMore } = createModal()
    const { rerender } = render(modal(['item-3'], 'first-page'))
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(loadMore).toHaveBeenCalledTimes(1)

    rerender(modal(['item-3'], 'first-page', true))
    rerender(modal(['item-3'], 'empty-page'))
    expect(loadMore).toHaveBeenCalledTimes(2)
    expect(mockNav.push).not.toHaveBeenCalled()

    rerender(modal(['item-3', 'item-4'], null))
    expect(mockNav.push).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('rss_item=item-4'),
      'key',
    )
  })

  it('pauses after the empty-page limit and resumes on the next press', () => {
    const { modal, loadMore } = createModal()
    const ids = ['item-3']
    const { rerender } = render(modal(ids, 'page-0'))
    fireEvent.keyDown(window, { key: 'ArrowRight' })

    for (let i = 0; i < MAX_CONSECUTIVE_EMPTY_PAGES; i++) {
      rerender(modal(ids, `page-${i}`, true))
      rerender(modal(ids, `page-${i + 1}`))
    }
    expect(loadMore).toHaveBeenCalledTimes(MAX_CONSECUTIVE_EMPTY_PAGES)
    expect(mockNav.push).not.toHaveBeenCalled()

    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(loadMore).toHaveBeenCalledTimes(MAX_CONSECUTIVE_EMPTY_PAGES + 1)
    rerender(modal(['item-3', 'item-4'], null))
    expect(mockNav.push).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('rss_item=item-4'),
      'key',
    )
  })

  it.each([{ nextIds: [] }, { nextIds: ['item-4'] }])(
    'cancels pending Next after switching feeds to $nextIds',
    ({ nextIds }) => {
      const { modal, loadMore } = createModal()
      const { rerender } = render(modal(['item-3'], 'first-page'))
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      rerender(modal(['item-3'], 'first-page', true))
      rerender(modal(['item-3', ...nextIds], 'other-page', false, Symbol('other-feed')))

      expect(loadMore).toHaveBeenCalledTimes(1)
      expect(mockNav.push).not.toHaveBeenCalled()
    },
  )
})
