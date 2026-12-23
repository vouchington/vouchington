import '@/test-helpers/i18n/mock-json-messages'
import { renderWhileTranslationsPend } from '@/test-helpers/i18n/read-before-translations'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import CommunityApplyPage, { generateMetadata } from './page'

const { mockGetCommunity, mockGetCurrentUser, mockHeaders, mockQuestions } = vi.hoisted(() => ({
  mockHeaders: vi.fn<VitestLooseMock>(),
  mockQuestions: vi.fn<VitestLooseMock>(),
  mockGetCommunity: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('next/headers'), () => ({ headers: mockHeaders }))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunityDetail: mockGetCommunity,
  getCommunityApplicationQuestions: mockQuestions,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/components/communities/application-form'), () => ({
  ApplicationForm: ({ questions }) => <div>{questions[0]?.question}</div>,
}))

describe('CommunityApplyPage', () => {
  const params = Promise.resolve({ slug: 'rewards' })

  it('renders the preview and application questions', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'visitor' })
    mockGetCommunity.mockResolvedValue({
      application: { id: 'original', name: 'Rewards', markdown: 'Private group' },
    })
    mockQuestions.mockResolvedValue({ questions: [{ question: 'Why join?' }] })
    render(await CommunityApplyPage({ params }))
    expect(screen.getByRole('heading', { name: 'Apply to Join Rewards' })).toBeInTheDocument()
    expect(screen.getByText('Private group')).toHaveAttribute('lang', '')
    expect(screen.getByText('Private group')).toHaveAttribute('dir', 'auto')
    expect(screen.getByRole('link', { name: 'Rewards' })).toHaveAttribute(
      'href',
      '/communities/rewards',
    )
    expect(mockQuestions).toHaveBeenCalledWith('original')
    expect(screen.getByText('Why join?')).toBeInTheDocument()
  })

  it('shows pending status instead of a second application', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'applicant' })
    mockGetCommunity.mockResolvedValue({
      community: { name: 'Rewards' },
      has_pending_application: true,
    })
    mockQuestions.mockResolvedValue({ questions: [] })
    render(await CommunityApplyPage({ params }))
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('redirects an active member back to the community', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'member' })
    mockGetCommunity.mockResolvedValue({
      community: { name: 'Rewards' },
      membership: { removed_at: null },
    })
    mockQuestions.mockResolvedValue({ questions: [] })
    await expect(CommunityApplyPage({ params })).rejects.toMatchObject({
      digest: expect.stringContaining(';/communities/rewards;'),
    })
  })

  it('returns 404 when detail is unavailable', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'banned' })
    mockGetCommunity.mockResolvedValue(null)
    mockQuestions.mockResolvedValue({ questions: [] })
    await expect(CommunityApplyPage({ params })).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
    })
  })

  it.each(['private-rewards', 'missing'])(
    'sends signed-out visitors back to %s after login',
    async slug => {
      mockGetCurrentUser.mockResolvedValue(null)
      mockHeaders.mockResolvedValue(
        new Headers({ 'x-pathname': `/communities/${slug}/apply`, 'x-search': 'ref=1' }),
      )
      mockGetCommunity.mockClear()
      const props = { params: Promise.resolve({ slug }) }
      expect(await generateMetadata(props)).toEqual({})
      await expect(CommunityApplyPage(props)).rejects.toMatchObject({
        digest: expect.stringContaining(`/login?next=%2Fcommunities%2F${slug}%2Fapply%3Fref%3D1`),
      })
      expect(mockGetCommunity).not.toHaveBeenCalled()
    },
  )

  it('uses the translated heading for an application preview', async () => {
    mockGetCurrentUser.mockResolvedValue({})
    mockGetCommunity.mockResolvedValue({ application: { id: 'original', name: 'Rewards' } })
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: 'rewards' }) })
    expect(metadata.title).toBe('Apply to Join Rewards')
  })
})

describe('read ordering', () => {
  it('starts the community read before translations resolve', async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'visitor' })
    await renderWhileTranslationsPend(mockGetCommunity, () =>
      CommunityApplyPage({ params: Promise.resolve({ slug: 'rewards' }) }),
    )

    expect(mockGetCommunity).toHaveBeenCalled()
  })
})
