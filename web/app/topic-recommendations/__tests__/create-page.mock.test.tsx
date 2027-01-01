import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetCurrentUser, mockGetMyContributionStatus, mockRedirect } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetMyContributionStatus: vi.fn<VitestLooseMock>(),
  mockRedirect: vi.fn<VitestLooseMock>(() => {
    throw new Error('redirect')
  }),
}))

vi.mock(
  import('next/headers'),
  () =>
    ({
      headers: async () => new Headers({ 'x-pathname': '/topic-recommendations/create' }),
    }) as unknown as typeof import('next/headers'),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/api/server'), () => ({
  getMyContributionStatus: mockGetMyContributionStatus,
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

vi.mock(import('@/components/topic-recommendations/topic-recommendation-form'), () => ({
  TopicRecommendationForm: () => <div data-testid='topic-recommendation-form' />,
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

import CreateTopicRecommendationPage from '../create/page'

describe('CreateTopicRecommendationPage', () => {
  beforeEach(() => {
    mockGetCurrentUser.mockReset()
    mockGetMyContributionStatus.mockReset()
    mockRedirect.mockReset()
    mockRedirect.mockImplementation(() => {
      throw new Error('redirect')
    })
  })

  it('redirects to /login when unauthenticated', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    await expect(
      CreateTopicRecommendationPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow('redirect')
    expect(mockRedirect).toHaveBeenCalledWith('/login?next=%2Ftopic-recommendations%2Fcreate')
  })

  it('renders the topic recommendation form when allowed', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', username: 'tester' })
    mockGetMyContributionStatus.mockResolvedValue({
      contribution_status: { allowed: true },
      daily_quota: { limit: 5, used: 0 },
      admission: { allowed: true },
      can_upgrade: true,
    })

    render(await CreateTopicRecommendationPage({ searchParams: Promise.resolve({}) }))
    expect(mockGetMyContributionStatus).toHaveBeenCalledWith({ action: 'topic_recommendation' })
    expect(screen.getByTestId('topic-recommendation-form')).toBeInTheDocument()
  })

  it('renders ContributionGatedCta with waitSeconds and canUpgrade when gated', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', username: 'tester' })
    mockGetMyContributionStatus.mockResolvedValue({
      contribution_status: { allowed: true },
      daily_quota: { limit: 3, used: 3 },
      admission: { allowed: false, reason: 'type_limit', retry_after_seconds: 900 },
      can_upgrade: true,
    })

    render(await CreateTopicRecommendationPage({ searchParams: Promise.resolve({}) }))
    const cta = screen.getByTestId('contribution-gated-cta')
    expect(cta).toHaveTextContent('suggest a topic')
    expect(cta).toHaveAttribute('data-can-upgrade', 'true')
    expect(cta).toHaveAttribute('data-wait-seconds', '900')
    expect(screen.queryByTestId('topic-recommendation-form')).toBeNull()
  })
})
