import { describe, expect, it, beforeEach, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { RssFeedItemModalShell } from '../../rss-feed-item-modal-shell'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

const mockNav = createNavMock()
vi.mock(import('../../rss-item-navigation-context'), () => ({
  useRssItemNavigation: () => mockNav,
}))

mockNav.setSearchParams('rss_item=item-1')
mockNav.setPathname('/news')

vi.mock(import('@/lib/rss-item-nav-context'), () => ({
  useRssItemNav: () => null,
}))

const DEFAULT_PROPS = {
  closeUrl: '/news',
  currentItemId: 'item-1',
  title: 'Item',
  previousUrl: '/news?rss_item=prev',
  nextUrl: '/news?rss_item=next',
} as const

describe('RssFeedItemModalShell focus-aware ArrowUp/Down', () => {
  beforeEach(() => {
    mockNav.reset()
    mockNav.setSearchParams('rss_item=item-1')
    mockNav.setPathname('/news')
  })

  it('navigates to the previous item on ArrowUp', () => {
    render(
      <RssFeedItemModalShell {...DEFAULT_PROPS}>
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    fireEvent.keyDown(window, { key: 'ArrowUp' })

    expect(mockNav.push).toHaveBeenCalledWith('/news?rss_item=prev', 'key')
  })

  it('navigates to the next item on ArrowDown', () => {
    render(
      <RssFeedItemModalShell {...DEFAULT_PROPS}>
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    fireEvent.keyDown(window, { key: 'ArrowDown' })

    expect(mockNav.push).toHaveBeenCalledWith('/news?rss_item=next', 'key')
  })

  describe('when focus is inside the scroll viewport', () => {
    function renderViewport(metrics: {
      scrollTop: number
      clientHeight: number
      scrollHeight: number
    }) {
      render(
        <RssFeedItemModalShell {...DEFAULT_PROPS}>
          <div>content</div>
        </RssFeedItemModalShell>,
      )
      const viewport = document.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement
      expect(viewport).toHaveAttribute('tabindex', '0')
      for (const [key, value] of Object.entries(metrics)) {
        Object.defineProperty(viewport, key, { configurable: true, value })
      }
      return viewport
    }

    it('leaves ArrowUp and ArrowDown to native scrolling in the middle of a long article', () => {
      const viewport = renderViewport({ scrollTop: 200, clientHeight: 400, scrollHeight: 1000 })

      fireEvent.keyDown(viewport, { key: 'ArrowUp' })
      fireEvent.keyDown(viewport, { key: 'ArrowDown' })

      expect(mockNav.push).not.toHaveBeenCalled()
    })

    it('navigates to the next item on ArrowDown once scrolled to the bottom', () => {
      const viewport = renderViewport({ scrollTop: 600, clientHeight: 400, scrollHeight: 1000 })

      fireEvent.keyDown(viewport, { key: 'ArrowDown' })

      expect(mockNav.push).toHaveBeenCalledWith('/news?rss_item=next', 'key')
    })

    it('navigates to the previous item on ArrowUp once scrolled to the top', () => {
      const viewport = renderViewport({ scrollTop: 0, clientHeight: 400, scrollHeight: 1000 })

      fireEvent.keyDown(viewport, { key: 'ArrowUp' })

      expect(mockNav.push).toHaveBeenCalledWith('/news?rss_item=prev', 'key')
    })

    it('does not navigate on ArrowDown at the top of a long article', () => {
      const viewport = renderViewport({ scrollTop: 0, clientHeight: 400, scrollHeight: 1000 })

      fireEvent.keyDown(viewport, { key: 'ArrowDown' })

      expect(mockNav.push).not.toHaveBeenCalled()
    })

    it('scrolls the viewport instead of navigating when focus is on a footer button', () => {
      const viewport = renderViewport({ scrollTop: 200, clientHeight: 400, scrollHeight: 1000 })
      const scrollBy = vi.fn<(options: ScrollToOptions) => void>()
      viewport.scrollBy = (options?: ScrollToOptions | number) =>
        scrollBy(options as ScrollToOptions)
      const footerButton = document.createElement('button')
      document.querySelector('[data-pw="rss-feed-item-modal"]')?.append(footerButton)

      fireEvent.keyDown(footerButton, { key: 'ArrowDown' })

      expect(scrollBy).toHaveBeenCalledWith({ top: 48 })
      expect(mockNav.push).not.toHaveBeenCalled()
    })

    it('navigates in both directions when the article is too short to scroll', () => {
      const viewport = renderViewport({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 })

      fireEvent.keyDown(viewport, { key: 'ArrowDown' })
      fireEvent.keyDown(viewport, { key: 'ArrowUp' })

      expect(mockNav.push).toHaveBeenCalledWith('/news?rss_item=next', 'key')
      expect(mockNav.push).toHaveBeenCalledWith('/news?rss_item=prev', 'key')
    })
  })

  it('navigates on ArrowLeft even when focus is inside the scroll content', () => {
    render(
      <RssFeedItemModalShell {...DEFAULT_PROPS}>
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    const viewport = document.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement
    fireEvent.keyDown(viewport, { key: 'ArrowLeft' })

    expect(mockNav.push).toHaveBeenCalledWith('/news?rss_item=prev', 'key')
  })

  it('does not navigate when another handler already called preventDefault on ArrowUp/Down', () => {
    render(
      <RssFeedItemModalShell {...DEFAULT_PROPS}>
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    // Simulate a widget (e.g. Radix DropdownMenu trigger) that calls preventDefault for Up/Down.
    const trigger = document.createElement('button')
    trigger.setAttribute('aria-haspopup', 'menu')
    document.body.append(trigger)
    trigger.addEventListener('keydown', e => e.preventDefault())

    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    fireEvent.keyDown(trigger, { key: 'ArrowUp' })

    expect(mockNav.push).not.toHaveBeenCalled()

    document.body.removeChild(trigger)
  })

  it('does not navigate on ArrowUp or ArrowDown when focus is inside a secondary dialog', () => {
    render(
      <RssFeedItemModalShell {...DEFAULT_PROPS}>
        <div>content</div>
      </RssFeedItemModalShell>,
    )

    // Simulate a portaled secondary dialog (e.g. "Send to followers")
    const secondaryDialog = document.createElement('div')
    secondaryDialog.setAttribute('role', 'dialog')
    const button = document.createElement('button')
    secondaryDialog.append(button)
    document.body.append(secondaryDialog)

    fireEvent.keyDown(button, { key: 'ArrowUp' })
    fireEvent.keyDown(button, { key: 'ArrowDown' })

    expect(mockNav.push).not.toHaveBeenCalled()

    document.body.removeChild(secondaryDialog)
  })

  it('resets the article scroll position when the current item changes', async () => {
    let rerender!: ReturnType<typeof render>['rerender']
    await act(async () => {
      ;({ rerender } = render(
        <RssFeedItemModalShell {...DEFAULT_PROPS}>
          <div>content</div>
        </RssFeedItemModalShell>,
      ))
    })
    const viewport = document.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement
    viewport.scrollTop = 300
    expect(viewport.scrollTop).toBe(300)

    await act(async () => {
      rerender(
        <RssFeedItemModalShell
          {...DEFAULT_PROPS}
          currentItemId='item-2'
        >
          <div>content</div>
        </RssFeedItemModalShell>,
      )
    })

    await waitFor(() => {
      const current = document.querySelector('[data-radix-scroll-area-viewport]') as HTMLElement
      expect(current.scrollTop).toBe(0)
    })
  })
})
