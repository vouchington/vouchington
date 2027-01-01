import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import type { ReactNode } from 'react'
import { screen } from '@testing-library/react'
import {
  BASE_MEMBERSHIP,
  renderWithProviders,
} from '@/test-helpers/components/memberships/plan-cards.mock-support'
import plansFixture from '../../../../api-fixtures/v1/responses/native.memberships.plans.default.json'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetPlans, mockGetMembership, mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetPlans: vi.fn<VitestLooseMock>(),
  mockGetMembership: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getPlans: mockGetPlans,
  getMembership: mockGetMembership,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>().mockResolvedValue('en-US'),
}))

vi.mock(import('next/headers'), () => ({
  headers: vi.fn<VitestLooseMock>().mockResolvedValue(new Headers()),
}))

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock(import('@/components/asides/about-voucha-aside'), () => ({
  AboutVouchaAside: () => <aside>about voucha</aside>,
}))

vi.mock(import('@/components/memberships/plan-comparison-table'), () => ({
  PlanComparisonTable: () => <div data-testid='plan-comparison-table' />,
}))

vi.mock(import('@/components/memberships/plan-faq'), () => ({
  PlanFAQ: () => <div data-testid='plan-faq' />,
}))

import PlansPage from './page'

describe('PlansPage', () => {
  beforeEach(() => {
    mockGetPlans.mockReset()
    mockGetPlans.mockResolvedValue(plansFixture)
    mockGetMembership.mockReset()
    mockGetMembership.mockResolvedValue({ membership: null })
    mockGetCurrentUser.mockReset()
    mockGetCurrentUser.mockResolvedValue(null)
  })

  it('does not render breadcrumbs or breadcrumb structured data', async () => {
    const ui = await PlansPage()
    const { container } = renderWithProviders(ui)

    expect(screen.getByRole('heading', { name: 'Plans' })).toBeInTheDocument()
    expect(
      screen.getByText(/Any signed-in account with a username can create communities/),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Free' })).toBeInTheDocument()
    expect(screen.getByTestId('plan-comparison-table')).toBeInTheDocument()
    expect(screen.getByTestId('plan-faq')).toBeInTheDocument()
    expect(container.querySelector('nav[aria-label="breadcrumb"]')).toBeNull()
    expect(container.querySelector('script[type="application/ld+json"]')).toBeNull()
  })

  it('offers sign in without requesting membership when signed out', async () => {
    renderWithProviders(await PlansPage())
    expect(mockGetMembership).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: /subscribe to plus/i })).toBeInTheDocument()
  })

  it('shows Free as current only after a confirmed empty membership', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1' })
    renderWithProviders(await PlansPage())
    expect(screen.getByRole('button', { name: /current plan/i })).toBeDisabled()
    expect(screen.getByRole('button', { name: /subscribe to plus/i })).toBeInTheDocument()
  })

  it('keeps comparison and retry available without offering checkout until a paid lookup succeeds', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1' })
    mockGetMembership.mockRejectedValueOnce(new Error('membership unavailable')).mockResolvedValue({
      membership: { ...BASE_MEMBERSHIP, product: plansFixture.products[0] },
      management: { provider: 'stripe' },
    })
    const view = renderWithProviders(await PlansPage())
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load this section.')
    expect(screen.getByTestId('plan-comparison-table')).toBeInTheDocument()
    expect(screen.queryByText(/current plan/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /subscribe/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' }).closest('form')).toHaveAttribute(
      'action',
      '/plans',
    )
    view.unmount()
    renderWithProviders(await PlansPage())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Manage Billing' })).toBeInTheDocument()
  })

  it('keeps plan benefits visible when the plans API fails', async () => {
    mockGetPlans.mockRejectedValue(new Error('plans unavailable'))
    renderWithProviders(await PlansPage())
    expect(
      screen.getByRole('button', { name: 'Post downvote counts: Not included' }),
    ).toBeInTheDocument()
  })
})

describe('read ordering', () => {
  it('starts the plans read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    mockGetPlans.mockResolvedValue(null)
    await renderWhileTranslationsPend(mockGetPlans, () => PlansPage())

    expect(mockGetPlans).toHaveBeenCalled()
  })
})
