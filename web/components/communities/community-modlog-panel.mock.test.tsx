import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommunityModlogPanel } from './community-modlog-panel'
import type { Community, CommunityModlogResponseBody } from '@/types/api-responses'

const fetchModlogMock = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(import('@/lib/api/client'), () => ({
  fetchCommunityModlog: fetchModlogMock,
}))

vi.mock(import('next/navigation'), () => ({
  useRouter: () => ({ push: vi.fn<VitestLooseMock>() }) as never,
}))

vi.mock(
  import('@/components/ui/button'),
  () =>
    ({
      Button: ({
        children,
        onClick,
        disabled,
      }: {
        children: ReactNode
        onClick?: () => void
        disabled?: boolean
      }) => (
        <button
          type='button'
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </button>
      ),
    }) as unknown as typeof import('@/components/ui/button'),
)

vi.mock(
  import('@/components/ui/card'),
  () =>
    ({
      Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      CardContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      CardDescription: ({ children }: { children: ReactNode }) => <p>{children}</p>,
      CardHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      CardTitle: ({ children, ...props }: { children: ReactNode; [k: string]: unknown }) => (
        <h2 {...props}>{children}</h2>
      ),
    }) as unknown as typeof import('@/components/ui/card'),
)

const community = { id: 'c-1', slug: 'test-community', name: 'Test' } as Community

const action1 = {
  id: 'a-1',
  community_id: 'c-1',
  actor_user_id: 'u-1',
  action_type: 'ban' as const,
  post_id: null,
  target_user_id: 'u-2',
  report_id: null,
  review_dispute_id: null,
  community_application_id: null,
  reason: 'Spam',
  metadata: {},
  created_at: '2026-06-01T10:00:00.000Z',
}

const dataWithAction: CommunityModlogResponseBody = {
  results: [{ __entity_type: 'moderator_action', id: 'a-1' }],
  page_info: { has_next_page: true, end_cursor: 'cursor-1', start_cursor: 'a-1' },
  moderator_actions: { 'a-1': action1 },
  users: {},
  posts: {},
  automod_rules: {},
}

const emptyData: CommunityModlogResponseBody = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
  moderator_actions: {},
  users: {},
  posts: {},
  automod_rules: {},
}

describe('CommunityModlogPanel', () => {
  beforeEach(() => {
    fetchModlogMock.mockReset()
  })

  it('renders heading', () => {
    render(
      <CommunityModlogPanel
        community={community}
        initialData={emptyData}
      />,
    )
    expect(screen.getByText('Moderator Action Log')).toBeInTheDocument()
  })

  it('renders empty state', () => {
    const { container } = render(
      <CommunityModlogPanel
        community={community}
        initialData={emptyData}
      />,
    )
    expect(container.querySelector('[data-pw="community-modlog-empty"]')).toBeTruthy()
  })

  it('renders action rows with data', () => {
    const { container } = render(
      <CommunityModlogPanel
        community={community}
        initialData={{
          ...dataWithAction,
          page_info: { ...dataWithAction.page_info, has_next_page: false },
        }}
      />,
    )
    expect(container.querySelector('[data-pw="community-modlog-row"]')).toBeTruthy()
    expect(screen.getByText('Ban')).toBeInTheDocument()
    expect(screen.getByText('Spam')).toBeInTheDocument()
  })

  it('renders human-readable action labels and never leaks raw action codes or actor UUIDs', () => {
    const missingActorUuid = '019f0000-0000-7000-8000-000000000099'
    const nullUsernameActorUuid = '019f0000-0000-7000-8000-000000000098'
    const namedActorUuid = '019f0000-0000-7000-8000-000000000097'
    const { container } = render(
      <CommunityModlogPanel
        community={community}
        initialData={{
          results: [
            { __entity_type: 'moderator_action', id: 'a-dismiss' },
            { __entity_type: 'moderator_action', id: 'a-resolve' },
            { __entity_type: 'moderator_action', id: 'a-escalate' },
            { __entity_type: 'moderator_action', id: 'a-system' },
          ],
          page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
          moderator_actions: {
            'a-dismiss': {
              ...action1,
              id: 'a-dismiss',
              actor_user_id: missingActorUuid,
              action_type: 'dismiss_report',
              reason: null,
            },
            'a-resolve': {
              ...action1,
              id: 'a-resolve',
              actor_user_id: nullUsernameActorUuid,
              action_type: 'resolve_report',
              reason: null,
            },
            'a-escalate': {
              ...action1,
              id: 'a-escalate',
              actor_user_id: namedActorUuid,
              action_type: 'report_escalate',
              reason: null,
            },
            'a-system': {
              ...action1,
              id: 'a-system',
              actor_user_id: null,
              action_type: 'story_rename',
              reason: null,
            },
          },
          posts: {},
          automod_rules: {},
          users: {
            [nullUsernameActorUuid]: {
              id: nullUsernameActorUuid,
              username: null,
            } as unknown as CommunityModlogResponseBody['users'][string],
            [namedActorUuid]: {
              id: namedActorUuid,
              username: 'mod_alice',
            } as unknown as CommunityModlogResponseBody['users'][string],
          },
        }}
      />,
    )

    for (const label of ['Dismiss report', 'Resolve report', 'Escalate report', 'Rename story']) {
      expect(screen.getByText(label)).toBeVisible()
    }
    expect(screen.getAllByText('Unknown moderator')).toHaveLength(2)
    expect(screen.getByText('@mod_alice')).toBeInTheDocument()
    expect(screen.getByText('System')).toBeInTheDocument()
    expect(container).not.toHaveTextContent('dismiss_report')
    expect(container).not.toHaveTextContent('resolve_report')
    expect(container).not.toHaveTextContent('report_escalate')
    expect(container).not.toHaveTextContent('story_rename')
    expect(container).not.toHaveTextContent(missingActorUuid)
    expect(container).not.toHaveTextContent(nullUsernameActorUuid)
  })

  it('loads more actions when Load more button is clicked', async () => {
    const page2Data: CommunityModlogResponseBody = {
      results: [{ __entity_type: 'moderator_action', id: 'a-2' }],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: 'a-2' },
      moderator_actions: {
        'a-2': { ...action1, id: 'a-2', action_type: 'lock', reason: null },
      },
      users: {},
      posts: {},
      automod_rules: {},
    }
    fetchModlogMock.mockResolvedValue(page2Data)

    render(
      <CommunityModlogPanel
        community={community}
        initialData={dataWithAction}
      />,
    )

    const loadMoreBtn = screen.getByText('Load more')
    fireEvent.click(loadMoreBtn)

    await waitFor(() => {
      expect(fetchModlogMock).toHaveBeenCalledWith('test-community', 'cursor-1')
    })
  })

  it('shows error message when load more fails', async () => {
    fetchModlogMock.mockRejectedValue(new Error('Network error'))

    render(
      <CommunityModlogPanel
        community={community}
        initialData={dataWithAction}
      />,
    )

    fireEvent.click(screen.getByText('Load more'))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Failed to load more')
    })
  })
})
