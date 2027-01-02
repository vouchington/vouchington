import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const { mockGetMyMessages, mockMessagesInboxClient } = vi.hoisted(() => ({
  mockGetMyMessages: vi.fn<VitestLooseMock>(),
  mockMessagesInboxClient: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server/messages'), () => ({
  getMyMessages: mockGetMyMessages,
}))

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav />,
}))

vi.mock(import('@/components/shared/page-header'), () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

vi.mock(
  import('@/lib/seo/metadata'),
  () =>
    ({
      createNoIndexMetadata: (t: string) => ({ title: t }),
    }) as unknown as typeof import('@/lib/seo/metadata'),
)

vi.mock(import('../messages-inbox-client'), () => ({
  MessagesInboxClient: (props: unknown) => {
    mockMessagesInboxClient(props)
    return <div data-pw='messages-inbox-client'>inbox</div>
  },
}))

import MessagesPage from '../page'

describe('MessagesPage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('renders MessagesInboxClient with conversations from API', async () => {
    mockGetMyMessages.mockResolvedValueOnce({
      results: [],
      page_info: { has_next_page: false, end_cursor: null },
    })
    const jsx = await MessagesPage()
    render(jsx)
    expect(screen.getByText('inbox')).toBeInTheDocument()
  })

  it('renders MessagesInboxClient even when API fails', async () => {
    mockGetMyMessages.mockRejectedValueOnce(new Error('network error'))
    const jsx = await MessagesPage()
    render(jsx)
    expect(screen.getByText('inbox')).toBeInTheDocument()
  })

  it('renders the Messages heading', async () => {
    mockGetMyMessages.mockResolvedValueOnce({
      results: [],
      page_info: { has_next_page: false, end_cursor: null },
    })
    const jsx = await MessagesPage()
    render(jsx)
    expect(screen.getByText('Messages')).toBeInTheDocument()
  })

  it('passes only the inbox conversation view model across the client boundary', async () => {
    mockGetMyMessages.mockResolvedValueOnce({
      results: [
        {
          id: 'conv-1',
          channel_type: 'direct_message',
          title: 'Project chat',
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-02T00:00:00.000Z',
          participant_usernames: ['avery', 'jordan'],
          created_by_id: 'user-1',
          participant_add_policy: 'owner_only',
          participants: [
            {
              id: 'p-1',
              conversation_id: 'conv-1',
              user_id: 'user-1',
              role: 'owner',
              created_at: '2026-01-01T00:00:00.000Z',
              username: 'avery',
              profile_image_id: 'img-1',
            },
          ],
          internal_secret: 'omit-me',
        },
        {
          id: 'conv-2',
          channel_type: 'direct_message',
          title: null,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
          created_by_id: 'user-2',
          participant_add_policy: 'all_members',
          participants: [],
          internal_secret: 'omit-me-too',
        },
      ],
      page_info: { has_next_page: true, end_cursor: 'cursor-1' },
    })

    const jsx = await MessagesPage()
    render(jsx)

    const props = mockMessagesInboxClient.mock.lastCall?.[0] as {
      initialConversations: Record<string, unknown>[]
      initialHasMore: boolean
      initialEndCursor: string | null
    }
    expect(Object.keys(props)).toEqual([
      'initialConversations',
      'initialHasMore',
      'initialEndCursor',
    ])
    expect(Object.keys(props.initialConversations[0]!)).toEqual([
      'id',
      'title',
      'updated_at',
      'participant_usernames',
    ])
    expect(props.initialConversations[0]).toEqual({
      id: 'conv-1',
      title: 'Project chat',
      updated_at: '2026-01-02T00:00:00.000Z',
      participant_usernames: ['avery', 'jordan'],
    })
    expect(Object.keys(props.initialConversations[1]!)).toEqual([
      'id',
      'title',
      'updated_at',
      'participant_usernames',
    ])
    expect(props.initialConversations[1]).toEqual({
      id: 'conv-2',
      title: null,
      updated_at: '2026-01-01T00:00:00.000Z',
      participant_usernames: [],
    })
    expect(props.initialHasMore).toBe(true)
    expect(props.initialEndCursor).toBe('cursor-1')
  })
})
