import '@/test-helpers/i18n/mock-json-messages'
import type { ReactElement, ReactNode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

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
  can_upgrade: false,
}

describe('ContributeCtaAside', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHeaders.mockResolvedValue(new Headers())
    mockStatus.mockResolvedValue(allowed)
  })

  it('renders nothing when not authenticated', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    const result = await ContributeCtaAside({ showWaits: true })
    const { container } = render(result as ReactElement)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders contribution links for authenticated users', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    const result = await ContributeCtaAside({})
    render(result as ReactElement)
    expect(screen.getByRole('heading', { name: 'Share your experience' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Write a review/ }).getAttribute('href')).toBe(
      '/reviews/create',
    )
    expect(screen.getByRole('link', { name: /Start a discussion/ }).getAttribute('href')).toBe(
      '/discussions/create',
    )
    expect(screen.getByRole('link', { name: /Add an experience/ }).getAttribute('href')).toBe(
      '/experiences/create',
    )
  })

  it('shows no wait on actions the server admits', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    render((await ContributeCtaAside({ showWaits: true })) as ReactElement)
    expect(screen.queryByText(/try again|New accounts can post/)).toBeNull()
  })

  it('shows the server-provided wait under each gated action only', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    mockStatus.mockImplementation(async ({ action }) =>
      action === 'discussion'
        ? {
            ...allowed,
            admission: { allowed: false, reason: 'type_limit', retry_after_seconds: 1563 },
          }
        : allowed,
    )
    render((await ContributeCtaAside({ showWaits: true })) as ReactElement)
    const wait = screen.getByText(
      'You have reached the posting limit. You can try again in 27 minutes.',
    )
    expect(wait.closest('li')).toHaveTextContent('Start a discussion')
    expect(screen.getAllByText(/try again/)).toHaveLength(1)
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
    render((await ContributeCtaAside({ showWaits: true })) as ReactElement)
    expect(screen.getAllByText('New accounts can post in 3 days.')).toHaveLength(3)
  })

  it('renders the actions without a wait when the status request fails', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    mockStatus.mockRejectedValue(new Error('status unavailable'))
    render((await ContributeCtaAside({ showWaits: true })) as ReactElement)
    expect(screen.getAllByRole('link')).toHaveLength(3)
    expect(screen.queryByText(/try again|New accounts can post/)).toBeNull()
  })

  it('makes no status calls and shows no wait unless the page asks for waits', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    mockStatus.mockResolvedValue({
      ...allowed,
      admission: { allowed: false, retry_after_seconds: 60 },
    })
    render((await ContributeCtaAside({})) as ReactElement)
    expect(mockStatus).not.toHaveBeenCalled()
    expect(screen.queryByText(/try again/)).toBeNull()
  })

  it('reads each action status by its primitive action so the create page read is shared', async () => {
    mockGetCurrentUser.mockResolvedValue({ account_type: null, id: 'user-1', roles: [] })
    await ContributeCtaAside({ showWaits: true })
    expect(
      mockStatus.mock.calls
        .map(([{ action }]) => action)
        .toSorted((a, b) => String(a).localeCompare(String(b))),
    ).toEqual(['discussion', 'experience', 'review'])
  })
})
