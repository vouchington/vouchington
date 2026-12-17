import '@/test-helpers/i18n/mock-json-messages'
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from 'vouchington-tooling/next-navigation-mock'
import { HackerNewsConfigProvider } from '../hacker-news-config-provider'
import { HackerNewsFilterToggle } from '../hacker-news-filter-toggle'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
const nav = createNavMock()

describe('Hacker News runtime visibility', () => {
  it('keeps the last setting during a stalled read and applies the next poll', async () => {
    nav.reset()
    vi.useFakeTimers()
    const config = { references_visible: true, post_time_range_cap: '1y' } as const
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            const signal = init?.signal
            signal?.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            )
          }),
      )
      .mockResolvedValueOnce(Response.json({ ...config, references_visible: false }))
    try {
      render(
        <HackerNewsConfigProvider initialConfig={config}>
          <HackerNewsFilterToggle />
        </HackerNewsConfigProvider>,
      )
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)
      expect(screen.getByRole('checkbox')).toBeInTheDocument()
      expect(nav.refresh).not.toHaveBeenCalled()

      await act(() => vi.advanceTimersByTimeAsync(20_000))
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
      expect(nav.refresh).toHaveBeenCalledOnce()
    } finally {
      fetchMock.mockRestore()
      vi.useRealTimers()
    }
  })
})
