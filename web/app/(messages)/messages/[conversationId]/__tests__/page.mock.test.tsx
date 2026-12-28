import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const {
  mockGetMyMessageThread,
  mockGetConversationParticipants,
  mockGetConversation,
  mockNotFound,
  mockGetCurrentUser,
} = vi.hoisted(() => ({
  mockGetMyMessageThread: vi.fn<VitestLooseMock>(),
  mockGetConversationParticipants: vi.fn<VitestLooseMock>(),
  mockGetConversation: vi.fn<VitestLooseMock>(),
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
  mockNotFound: vi.fn<VitestLooseMock>(() => {
    throw new Error('NOT_FOUND')
  }),
}))

vi.mock(import('@/lib/api/server/messages'), () => ({
  getMyMessageThread: mockGetMyMessageThread,
  getConversationParticipants: mockGetConversationParticipants,
  getConversation: mockGetConversation,
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      notFound: mockNotFound,
      redirect: vi.fn<VitestLooseMock>(),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(
  import('@/lib/seo/metadata'),
  () =>
    ({
      createNoIndexMetadata: (t?: string) => (t ? { title: t, noIndex: true } : { noIndex: true }),
    }) as unknown as typeof import('@/lib/seo/metadata'),
)

vi.mock(import('react'), async () => {
  const actual = await vi.importActual<typeof import('react')>('react')
  return {
    ...actual,
    Suspense: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  } as unknown as typeof import('react')
})

vi.mock(import('../conversation-page-client'), () => ({
  DirectMessagePageClient: ({
    initialParticipants,
  }: {
    initialParticipants: { user_id: string | null; username?: string | null }[]
  }) => (
    <div data-pw='dm-page-client'>
      client
      {initialParticipants.map(p => (
        <span key={p.user_id}>{p.username}</span>
      ))}
    </div>
  ),
}))

import * as pageModule from '../page'

const { default: DirectMessagePage, generateMetadata } = pageModule

describe('DirectMessagePage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockNotFound.mockImplementation(() => {
      throw new Error('NOT_FOUND')
    })
  })

  it('renders DirectMessagePageClient when thread exists', async () => {
    mockGetCurrentUser.mockResolvedValueOnce({ id: 'user-1' })
    mockGetMyMessageThread.mockResolvedValueOnce({
      results: [],
      page_info: { has_next_page: false, end_cursor: null },
    })
    mockGetConversationParticipants
      .mockResolvedValueOnce({
        results: [{ user_id: 'user-1', username: 'me' }],
        page_info: { has_next_page: true, end_cursor: 'next' },
      })
      .mockResolvedValueOnce({
        results: [{ user_id: 'user-2', username: 'other' }],
        page_info: { has_next_page: false, end_cursor: null },
      })
    mockGetConversation.mockResolvedValueOnce(null)
    const jsx = await DirectMessagePage({ params: Promise.resolve({ conversationId: 'conv-1' }) })
    render(jsx)
    expect(screen.getByText('client')).toBeInTheDocument()
    expect(screen.getByText('other')).toBeVisible()
    expect(mockGetConversationParticipants).toHaveBeenLastCalledWith('conv-1', {
      after: 'next',
      limit: 50,
    })
  })

  it('calls notFound when thread is missing', async () => {
    mockGetCurrentUser.mockResolvedValueOnce({ id: 'user-1' })
    mockGetMyMessageThread.mockResolvedValueOnce(null)
    await expect(
      DirectMessagePage({ params: Promise.resolve({ conversationId: 'conv-1' }) }),
    ).rejects.toThrow('NOT_FOUND')
    expect(mockNotFound).toHaveBeenCalled()
  })

  describe('generateMetadata', () => {
    it('exports generateMetadata instead of a static generic Messages title', () => {
      expect(typeof generateMetadata).toBe('function')
      expect('metadata' in pageModule).toBe(false)
    })

    it('returns a conversation-specific title after auth and thread verification', async () => {
      mockGetCurrentUser.mockResolvedValueOnce({ id: 'user-1' })
      mockGetMyMessageThread.mockResolvedValueOnce({
        results: [],
        page_info: { has_next_page: false, end_cursor: null },
      })
      mockGetConversationParticipants.mockResolvedValueOnce({
        page_info: { has_next_page: false, end_cursor: null },
        results: [
          {
            id: 'p-1',
            conversation_id: 'conv-1',
            user_id: 'user-1',
            role: 'owner',
            created_at: '2026-01-01T00:00:00Z',
            username: 'me',
            profile_image_id: null,
          },
          {
            id: 'p-2',
            conversation_id: 'conv-1',
            user_id: 'user-2',
            role: 'member',
            created_at: '2026-01-01T00:00:00Z',
            username: 'alice',
            profile_image_id: null,
          },
        ],
      })

      const meta = await generateMetadata({ params: Promise.resolve({ conversationId: 'conv-1' }) })
      expect(meta).toEqual({ title: '@alice | Messages', noIndex: true })
    })

    it('falls back to Conversation | Messages when there are no other participants', async () => {
      mockGetCurrentUser.mockResolvedValueOnce({ id: 'user-1' })
      mockGetMyMessageThread.mockResolvedValueOnce({
        results: [],
        page_info: { has_next_page: false, end_cursor: null },
      })
      mockGetConversationParticipants.mockResolvedValueOnce({
        results: [],
        page_info: { has_next_page: false, end_cursor: null },
      })

      const meta = await generateMetadata({ params: Promise.resolve({ conversationId: 'conv-1' }) })
      expect(meta).toEqual({ title: 'Conversation | Messages', noIndex: true })
    })

    it('does not leak title or call /api/v1/my/* when unauthenticated', async () => {
      mockGetCurrentUser.mockResolvedValueOnce(null)

      const meta = await generateMetadata({ params: Promise.resolve({ conversationId: 'conv-1' }) })
      expect(meta).toEqual({ noIndex: true })
      expect(mockGetMyMessageThread).not.toHaveBeenCalled()
      expect(mockGetConversationParticipants).not.toHaveBeenCalled()
    })

    it('does not leak title when thread is missing or unauthorized', async () => {
      mockGetCurrentUser.mockResolvedValueOnce({ id: 'user-1' })
      mockGetMyMessageThread.mockResolvedValueOnce(null)

      const meta = await generateMetadata({ params: Promise.resolve({ conversationId: 'conv-1' }) })
      expect(meta).toEqual({ noIndex: true })
      expect(mockGetConversationParticipants).not.toHaveBeenCalled()
    })
  })
})
