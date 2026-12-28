import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import CommunityMembersPage, { generateMetadata } from './page'

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(async () => 'en'),
}))

const { mockGetCommunity, mockGetCommunityMembers, mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockGetCommunity: vi.fn<VitestLooseMock>(),
  mockGetCommunityMembers: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      notFound: vi.fn<VitestLooseMock>(() => {
        throw new Error('notFound')
      }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/server'), () => ({
  getCommunity: mockGetCommunity,
  getCommunityMembers: mockGetCommunityMembers,
}))

vi.mock(import('@/components/communities/community-members-manager'), () => ({
  CommunityMembersManager: () => <div>members manager</div>,
}))

const communityData = {
  community: { id: 'community-1', name: 'Rewards', slug: 'rewards' },
  membership: null,
}
const membersData = { results: [], page_info: { has_next_page: false } }

describe('CommunityMembersPage', () => {
  beforeEach(() => {
    mockGetCurrentUser.mockReset().mockResolvedValue(null)
    mockGetCommunity.mockReset()
    mockGetCommunityMembers.mockReset()
    mockGetCommunity.mockResolvedValue(communityData)
    mockGetCommunityMembers.mockResolvedValue(membersData)
  })

  it('titles the page with a colon, not an em-dash', async () => {
    mockGetCommunity.mockResolvedValue({ community: { name: 'Rewards' } })
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'rewards' }) })
    expect(metadata.title).toBe('Members: Rewards')
  })

  it('does not name the tab for someone whose application is pending', async () => {
    mockGetCommunity.mockResolvedValue({
      community: { name: 'Rewards' },
      has_pending_application: true,
    })
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: 'rewards' }),
    })
    expect(metadata.title).toBeUndefined()
  })

  it('renders the members page without a duplicate h1 or redundant sr-only h2', async () => {
    const result = await CommunityMembersPage({ params: Promise.resolve({ slug: 'rewards' }) })
    render(result)
    expect(screen.getByText('members manager')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
    expect(mockGetCommunityMembers).toHaveBeenCalled()
  })

  it('starts the list alongside the explicit viewer read and returns before list data', async () => {
    const started = Promise.withResolvers<void>()
    const viewer = Promise.withResolvers<{ id: string; roles: string[] }>()
    const list = Promise.withResolvers<typeof membersData>()
    mockGetCurrentUser.mockReturnValue(viewer.promise)
    mockGetCommunityMembers.mockImplementation(() => {
      started.resolve()
      return list.promise
    })
    const page = CommunityMembersPage({ params: Promise.resolve({ slug: 'rewards' }) })
    await started.promise
    viewer.resolve({ id: 'user-1', roles: [] })
    await page
    expect(mockGetCommunityMembers).toHaveBeenCalledOnce()
    list.resolve(membersData)
  })

  it('awaits list errors for signed-out viewers', async () => {
    mockGetCommunityMembers.mockRejectedValue(new Error('list unavailable'))
    await expect(
      CommunityMembersPage({ params: Promise.resolve({ slug: 'rewards' }) }),
    ).rejects.toThrow('list unavailable')
  })

  it('calls notFound when has_pending_application is true', async () => {
    mockGetCommunity.mockResolvedValue({ ...communityData, has_pending_application: true })
    await expect(
      CommunityMembersPage({ params: Promise.resolve({ slug: 'rewards' }) }),
    ).rejects.toThrow('notFound')
    expect(mockGetCommunityMembers).not.toHaveBeenCalled()
  })
})

describe('read ordering', () => {
  it('starts the community read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue(null)
    await renderWhileTranslationsPend(mockGetCommunity, () =>
      CommunityMembersPage({ params: Promise.resolve({ slug: 'rewards' }) }),
    )

    expect(mockGetCommunity).toHaveBeenCalled()
  })
})
