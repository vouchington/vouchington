import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetCurrentUser, mockGetMyContributionStatus, mockRedirect, mockHeaders } = vi.hoisted(
  () => ({
    mockGetCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue(null),
    mockGetMyContributionStatus: vi.fn<VitestLooseMock>(),
    mockRedirect: vi.fn<VitestLooseMock>(() => {
      throw new Error('redirect')
    }),
    mockHeaders: vi.fn<VitestLooseMock>().mockResolvedValue({ get: () => null }),
  }),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/api/server'), () => ({
  getMyContributionStatus: mockGetMyContributionStatus,
}))

vi.mock(import('next/headers'), () => ({
  headers: mockHeaders,
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      redirect: mockRedirect,
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock(
  import('@/components/asides/posts-discovery-aside'),
  () =>
    ({
      PostsDiscoveryAside: () => null,
    }) as unknown as typeof import('@/components/asides/posts-discovery-aside'),
)

vi.mock(import('@/components/posts/submit-link-form'), () => ({
  SubmitLinkForm: () => <div data-testid='submit-link-form' />,
}))

vi.mock(import('@/components/posts/contribution-gated-cta'), () => ({
  ContributionGatedCta: ({
    actionNoun,
    canUpgrade,
    waitSeconds,
  }: {
    actionNoun?: string
    canUpgrade: boolean
    waitSeconds?: number | null
  }) => (
    <div
      data-testid='contribution-gated-cta'
      data-can-upgrade={String(canUpgrade)}
      data-wait-seconds={String(waitSeconds)}
    >
      {actionNoun}
    </div>
  ),
}))

import CreateLinkPage from '../create/page'

describe('CreateLinkPage', () => {
  beforeEach(() => {
    mockGetCurrentUser.mockReset()
    mockGetCurrentUser.mockResolvedValue(null)
    mockGetMyContributionStatus.mockReset()
    mockGetMyContributionStatus.mockResolvedValue({
      contribution_status: { allowed: true },
      daily_quota: { limit: 10, used: 0 },
      admission: { allowed: true },
      can_upgrade: true,
    })
    mockRedirect.mockReset()
    mockRedirect.mockImplementation(() => {
      throw new Error('redirect')
    })
  })

  it('redirects to /login when unauthenticated', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    mockHeaders.mockResolvedValue(
      new Headers({ 'x-pathname': '/links/create', 'x-search': 'topic=a%26b&via=feed' }),
    )
    await expect(CreateLinkPage()).rejects.toThrow('redirect')
    expect(mockRedirect).toHaveBeenCalledWith(
      '/login?next=%2Flinks%2Fcreate%3Ftopic%3Da%2526b%26via%3Dfeed',
    )
  })

  it('renders the submit link form for authenticated user', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', username: 'tester' })
    const ui = await CreateLinkPage()
    render(ui)
    expect(mockGetMyContributionStatus).toHaveBeenCalledWith({})
    expect(screen.getByTestId('submit-link-form')).toBeInTheDocument()
    expect(screen.getByText('Submit a Link')).toBeInTheDocument()
  })

  it('renders ContributionGatedCta with waitSeconds and canUpgrade when admission is blocked', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', username: 'tester' })
    mockGetMyContributionStatus.mockResolvedValue({
      contribution_status: { allowed: true },
      daily_quota: { limit: 5, used: 1 },
      admission: { allowed: false, reason: 'type_limit', retry_after_seconds: 1_723 },
      can_upgrade: false,
    })
    const ui = await CreateLinkPage()
    render(ui)
    const cta = screen.getByTestId('contribution-gated-cta')
    expect(cta).toHaveTextContent('submit a link')
    expect(cta).toHaveAttribute('data-can-upgrade', 'false')
    expect(cta).toHaveAttribute('data-wait-seconds', '1723')
    expect(screen.queryByTestId('submit-link-form')).toBeNull()
  })
})
