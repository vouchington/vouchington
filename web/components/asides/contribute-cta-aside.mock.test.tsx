import '@/test-helpers/i18n/mock-json-messages'
import type { ReactElement, ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { configure, render, screen } from '@testing-library/react'

configure({ testIdAttribute: 'data-pw' })

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        ...props
      }: {
        children: ReactNode
        href: string
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/headers'), () => ({
  headers: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getMyContributionStatus: vi.fn<VitestLooseMock>(),
}))

import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyContributionStatus } from '@/lib/api/server'
import { headers } from 'next/headers'
import { ContributeCtaAside } from './contribute-cta-aside'

const mockGetCurrentUser = vi.mocked(getCurrentUser)
const mockHeaders = vi.mocked(headers)
const mockStatus = vi.mocked(getMyContributionStatus)

const allowed = {
  contribution_status: { allowed: true },
  daily_quota: { limit: 10, used: 0 },
  admission: { allowed: true },
}

describe('ContributeCtaAside', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHeaders.mockResolvedValue(new Headers())
    mockStatus.mockResolvedValue(allowed)
  })

  it('renders nothing when not authenticated', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    const result = await ContributeCtaAside()
    const { container } = render(result as ReactElement)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders contribution links for authenticated users', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    const result = await ContributeCtaAside()
    render(result as ReactElement)
    expect(screen.getByRole('heading', { name: 'Share your experience' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Write a review/ }).getAttribute('href')).toBe(
      '/reviews/create',
    )
    expect(screen.getByRole('link', { name: /Start a discussion/ }).getAttribute('href')).toBe(
      '/discussions/create',
    )
    expect(screen.getByRole('link', { name: /Add a data point/ }).getAttribute('href')).toBe(
      '/data-points/create',
    )
  })

  it('shows no wait on actions the server admits', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    render((await ContributeCtaAside()) as ReactElement)
    expect(screen.queryByTestId('contribute-cta-aside-wait')).toBeNull()
  })

  it('shows the server-provided wait under each gated action only', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    mockStatus.mockImplementation(async options =>
      options?.action === 'discussion'
        ? {
            ...allowed,
            admission: { allowed: false, reason: 'type_limit', retry_after_seconds: 1563 },
          }
        : allowed,
    )
    render((await ContributeCtaAside()) as ReactElement)
    const waits = screen.getAllByTestId('contribute-cta-aside-wait')
    expect(waits).toHaveLength(1)
    expect(waits[0]).toHaveTextContent(
      'You have reached the posting limit. You can try again in 27 minutes.',
    )
    expect(waits[0]!.closest('li')).toHaveTextContent('Start a discussion')
  })

  it('shows the new-account wait from the status the server computed', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    mockStatus.mockResolvedValue({
      ...allowed,
      contribution_status: {
        allowed: false,
        reason: 'account_too_new',
        gated_until: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      },
      admission: { allowed: false },
    })
    render((await ContributeCtaAside()) as ReactElement)
    const waits = screen.getAllByTestId('contribute-cta-aside-wait')
    expect(waits).toHaveLength(3)
    expect(waits[0]).toHaveTextContent('New accounts can post in 3 days.')
  })

  it('renders the actions without a wait when the status request fails', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    mockStatus.mockRejectedValue(new Error('status unavailable'))
    render((await ContributeCtaAside()) as ReactElement)
    expect(screen.getAllByRole('link')).toHaveLength(3)
    expect(screen.queryByTestId('contribute-cta-aside-wait')).toBeNull()
  })
})
