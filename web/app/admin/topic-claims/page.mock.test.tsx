import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetStaffTopicClaims } = vi.hoisted(() => ({
  mockGetStaffTopicClaims: vi.fn<VitestLooseMock>(),
}))

const mockUser = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockUser }))
vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  redirect: (path: string) => {
    throw new Error(`redirect to ${path}`)
  },
}))

vi.mock(import('@/lib/api/server/topic-claims'), () => ({
  getStaffTopicClaims: mockGetStaffTopicClaims,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav data-pw='breadcrumbs' />,
}))

vi.mock(import('@/components/admin/topic-claim-review'), () => ({
  TopicClaimReview: ({ claim }: { claim: { id: string } }) => (
    <div data-pw='topic-claim-review'>{claim.id}</div>
  ),
}))

import AdminTopicClaimsPage, { generateMetadata } from './page'

function makeClaim(id: string) {
  return {
    id,
    topic_id: 'topic-1',
    claimant_user_id: 'user-1',
    claimed_role: 'Card issuer',
    evidence: '',
    verification_method: null,
    submitted_at: null,
    verified_at: null,
    verified_by_id: null,
    rejected_at: null,
    rejected_by_id: null,
    rejection_reason: null,
    revoked_at: null,
    revoked_by_id: null,
    revocation_reason: null,
    verification_hostname_id: null,
    verification_token_issued_at: null,
    domain_verified_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

describe('AdminTopicClaimsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetStaffTopicClaims.mockReset()
    mockUser.mockResolvedValue({ roles: ['administrator'] })
  })

  it.each([null, { roles: ['developer'] }, { roles: ['user'] }])(
    'redirects %j before loading claims or returning a title',
    async user => {
      mockUser.mockResolvedValue(user)
      await expect(AdminTopicClaimsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
        'redirect to /',
      )
      expect(mockGetStaffTopicClaims).not.toHaveBeenCalled()
      await expect(generateMetadata()).rejects.toThrow('redirect to /')
    },
  )

  it.each(['administrator', 'moderator'])('renders the heading and title for a %s', async role => {
    mockUser.mockResolvedValue({ roles: [role] })
    mockGetStaffTopicClaims.mockResolvedValueOnce({
      page_info: { has_next_page: false },
      claims: [],
    })

    render(await AdminTopicClaimsPage({ searchParams: Promise.resolve({}) }))

    expect((await generateMetadata()).title).toContain('Topic Claims')
    expect(screen.getByText('Topic Claims')).toBeVisible()
  })

  it('renders empty state when no claims', async () => {
    mockGetStaffTopicClaims.mockResolvedValueOnce({
      page_info: { has_next_page: false },
      claims: [],
    })

    render(await AdminTopicClaimsPage({ searchParams: Promise.resolve({}) }))

    expect(screen.getByText('No pending claims.')).toBeVisible()
  })

  it('renders TopicClaimReview for each claim', async () => {
    mockGetStaffTopicClaims.mockResolvedValueOnce({
      page_info: { has_next_page: false },
      claims: [makeClaim('claim-1'), makeClaim('claim-2')],
    })

    const { container } = render(await AdminTopicClaimsPage({ searchParams: Promise.resolve({}) }))

    const reviews = container.querySelectorAll('[data-pw="topic-claim-review"]')
    expect(reviews).toHaveLength(2)
    expect(reviews[0]).toHaveTextContent('claim-1')
    expect(reviews[1]).toHaveTextContent('claim-2')
  })

  it('keeps the verified filter when paging', async () => {
    mockGetStaffTopicClaims.mockResolvedValueOnce({
      page_info: { has_next_page: true, end_cursor: 'next' },
      claims: [makeClaim('verified-claim')],
    })
    render(
      await AdminTopicClaimsPage({
        searchParams: Promise.resolve({ verified_only: 'true', after: 'start' }),
      }),
    )
    expect(mockGetStaffTopicClaims).toHaveBeenCalledWith(true, 'start')
    expect(screen.getByRole('link', { name: 'Verified' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Next page' })).toHaveAttribute(
      'href',
      '/admin/topic-claims?verified_only=true&after=next',
    )
  })

  it('has data-pw on admin container', async () => {
    mockGetStaffTopicClaims.mockResolvedValueOnce({
      page_info: { has_next_page: false },
      claims: [],
    })

    const { container } = render(await AdminTopicClaimsPage({ searchParams: Promise.resolve({}) }))

    expect(container.querySelector('[data-pw="admin-topic-claims"]')).not.toBeNull()
  })
})
