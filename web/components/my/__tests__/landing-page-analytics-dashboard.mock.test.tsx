import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { LandingPageAnalytics } from '@/types/landing-pages'
import { LandingPageAnalyticsDashboard } from '../landing-page-analytics-dashboard'

const refresh = vi.fn<() => void>()

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: () => ({ refresh }) as never,
}))

function analyticsWith(overrides: Partial<LandingPageAnalytics>): LandingPageAnalytics {
  return {
    status: 'ready',
    computed_at: '2026-12-11T10:00:00.000Z',
    total_visits: 0,
    total_clicks: 0,
    ctr: 0,
    unique_visitors: 0,
    item_clicks: [],
    daily_stats: [],
    utm_sources: [],
    conversion_funnel: {
      total_visits: 0,
      total_clicks: 0,
      total_signups: 0,
      visit_to_click_rate: 0,
    },
    ...overrides,
  }
}

describe('LandingPageAnalyticsDashboard refresh', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    refresh.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not poll a ready result', () => {
    render(
      <LandingPageAnalyticsDashboard
        analytics={analyticsWith({})}
        items={[]}
      />,
    )

    vi.advanceTimersByTime(60_000)

    expect(refresh).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('refreshes only on request while pending and removes the action once ready', () => {
    const { rerender } = render(
      <LandingPageAnalyticsDashboard
        analytics={analyticsWith({ status: 'pending', computed_at: null })}
        items={[]}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Computing')
    act(() => {
      vi.advanceTimersByTime(300_000)
    })
    expect(refresh).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(refresh).toHaveBeenCalledTimes(1)

    act(() => {
      vi.advanceTimersByTime(300_000)
    })
    expect(refresh).toHaveBeenCalledTimes(1)

    rerender(
      <LandingPageAnalyticsDashboard
        analytics={analyticsWith({})}
        items={[]}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
