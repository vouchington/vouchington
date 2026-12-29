import { ApiError } from '@vouchington/api-client'
import { toast } from 'sonner'
import { ErrorMessages } from '@/lib/i18n/error-messages'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const mockGetActiveParticipants = vi.hoisted(() => vi.fn<VitestLooseMock>())
const { mockAddParticipant, mockRemoveParticipant, mockUpdatePolicy, mockPush } = vi.hoisted(
  () => ({
    mockAddParticipant: vi.fn<VitestLooseMock>(),
    mockRemoveParticipant: vi.fn<VitestLooseMock>(),
    mockUpdatePolicy: vi.fn<VitestLooseMock>(),
    mockPush: vi.fn<VitestLooseMock>(),
  }),
)
vi.mock(import('@/lib/api/client/messages'), () => ({
  getConversationParticipantPolicy: vi.fn<VitestLooseMock>().mockResolvedValue('owner_only'),
  addConversationParticipant: mockAddParticipant,
  removeConversationParticipant: mockRemoveParticipant,
  getActiveParticipants: mockGetActiveParticipants,
  updateConversationParticipantPolicy: mockUpdatePolicy,
}))
vi.mock(import('@/lib/api/client/users'), () => ({
  searchUsers: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: mockPush }),
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(
  import('@/components/shared/user-avatar'),
  () =>
    ({
      UserAvatar: ({ username }: { username: string }) => <span>{username}</span>,
    }) as unknown as typeof import('@/components/shared/user-avatar'),
)
vi.mock(
  import('@/components/shared/entity-autocomplete'),
  () =>
    ({
      EntityAutocomplete: ({
        onSelect,
        ariaLabel,
        dataPw,
      }: {
        onSelect: (item: UserSearchResult, helpers: { setQuery: (q: string) => void }) => void
        ariaLabel?: string
        dataPw?: { input?: string; item?: string }
        [k: string]: unknown
      }) => (
        <button
          type='button'
          data-pw={dataPw?.item}
          aria-label={ariaLabel}
          onClick={() =>
            onSelect({ id: 'new-u', username: 'newuser' } as UserSearchResult, {
              setQuery: vi.fn<VitestLooseMock>(),
            })
          }
        >
          Add
        </button>
      ),
    }) as unknown as typeof import('@/components/shared/entity-autocomplete'),
)
import type { UserSearchResult } from '@/types/user'
import { ParticipantsPanel } from '../participants-panel'
import type { DirectMessageParticipant } from '@/types/messages'

function makeParticipant(
  id: string,
  userId: string,
  username: string | null = null,
): DirectMessageParticipant {
  return {
    id,
    conversation_id: 'conv-1',
    user_id: userId,
    role: 'member',
    created_at: '2026-01-01T00:00:00Z',
    username,
    profile_image_id: null,
  }
}

const OWNER = makeParticipant('p-owner', 'user-owner', 'owneruser')
const MEMBER = makeParticipant('p-member', 'user-member', 'memberuser')

const defaults = {
  conversationId: 'conv-1',
  currentUserId: 'user-owner',
  isOwner: true,
  initialParticipants: [OWNER, MEMBER],
  initialParticipantAddPolicy: 'owner_only' as const,
}

function renderPanel(extra?: Partial<Parameters<typeof ParticipantsPanel>[0]>) {
  return render(
    <ParticipantsPanel
      {...defaults}
      {...extra}
    />,
  )
}

function confirmRemoval(container: HTMLElement) {
  fireEvent.click(container.querySelector('[data-pw="remove-participant-button"]')!)
  fireEvent.click(container.querySelector('[data-pw="confirm-remove-participant"]')!)
}

describe('ParticipantsPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.resetAllMocks()
    vi.spyOn(toast, 'error')
  })

  it('renders participant list with usernames', () => {
    renderPanel()
    expect(screen.getByText('@owneruser')).toBeInTheDocument()
    expect(screen.getByText('@memberuser')).toBeInTheDocument()
  })

  it('owner sees remove button for other participants', () => {
    const { container } = renderPanel()
    expect(container.querySelector('[data-pw="remove-participant-button"]')).not.toBeNull()
  })

  it('remove button shows confirm step on click', () => {
    const { container } = renderPanel()
    fireEvent.click(container.querySelector('[data-pw="remove-participant-button"]')!)
    expect(container.querySelector('[data-pw="confirm-remove-participant"]')).not.toBeNull()
  })

  it.each([true, false])('owner removes a participant (roster available: %s)', async available => {
    mockRemoveParticipant.mockResolvedValueOnce(undefined)
    if (available) mockGetActiveParticipants.mockResolvedValueOnce([OWNER])
    else mockGetActiveParticipants.mockRejectedValueOnce(new Error('Unavailable'))
    confirmRemoval(renderPanel().container)
    await waitFor(() => {
      expect(mockRemoveParticipant).toHaveBeenCalledWith('conv-1', 'user-member')
      expect(screen.queryByText('@memberuser')).toBeNull()
      expect(toast.error).toHaveBeenCalledTimes(available ? 0 : 1)
    })
  })

  it('non-owner sees leave button', () => {
    const { container } = renderPanel({ currentUserId: 'user-member', isOwner: false })
    expect(container.querySelector('[data-pw="leave-conversation-button"]')).not.toBeNull()
  })

  it('leave conversation calls remove and navigates', async () => {
    mockRemoveParticipant.mockResolvedValueOnce(undefined)
    const { container } = renderPanel({ currentUserId: 'user-member', isOwner: false })
    fireEvent.click(
      container.querySelector('[data-pw="leave-conversation-button"]') as HTMLButtonElement,
    )
    await waitFor(() => {
      expect(mockRemoveParticipant).toHaveBeenCalledWith('conv-1', 'user-member')
      expect(mockGetActiveParticipants).not.toHaveBeenCalled()
      expect(mockPush).toHaveBeenCalledWith('/messages')
    })
  })

  it('owner sees add participant button when policy is owner_only', () => {
    const { container } = renderPanel()
    expect(container.querySelector('[data-pw="add-participant-button"]')).not.toBeNull()
  })

  it('all_members policy shows add button for non-owner', () => {
    const { container } = renderPanel({
      currentUserId: 'user-member',
      isOwner: false,
      initialParticipantAddPolicy: 'all_members',
    })
    expect(container.querySelector('[data-pw="add-participant-button"]')).not.toBeNull()
  })

  describe.each([true, false])('when the roster refresh succeeds: %s', refreshed => {
    it.each([
      [403, 'CONVERSATION_MESSAGES_REFUSED', 'This person does not accept messages from you.'],
      [
        403,
        'CONVERSATION_PARTICIPANT_BLOCKED',
        'A block or mute prevents this person from joining the group.',
      ],
      [400, 'CONVERSATION_PARTICIPANT_LIMIT', 'This group has reached its participant limit.'],
    ] as const)('refreshes the roster and explains %s %s', async (status, code, message) => {
      const roster = [OWNER, MEMBER, makeParticipant('p-last', 'last', 'lastuser')]
      if (refreshed) mockGetActiveParticipants.mockResolvedValueOnce(roster)
      else mockGetActiveParticipants.mockRejectedValueOnce(new Error('offline'))
      mockAddParticipant.mockRejectedValueOnce(new ApiError('server message', status, { code }))
      const onParticipantsChange = vi.fn<(participants: DirectMessageParticipant[]) => void>()
      const { container } = renderPanel({ onParticipantsChange })
      fireEvent.click(container.querySelector('[data-pw="add-participant-button"]')!)
      fireEvent.click(container.querySelector('[data-pw="add-participant-item"]')!)
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message))
      expect(onParticipantsChange.mock.calls).toEqual(refreshed ? [[roster]] : [])
      const warning = 'Could not refresh the participant list. Reload before sending a message.'
      expect(vi.mocked(toast.error).mock.calls).toEqual(
        refreshed ? [[message]] : [[warning], [message]],
      )
    })
  })

  it('does not refresh for other bad requests even if the text mentions the limit', async () => {
    mockAddParticipant.mockRejectedValueOnce(
      new ApiError('This group has reached its participant limit.', 400, { code: 'INVALID_INPUT' }),
    )
    const { container } = renderPanel()
    fireEvent.click(container.querySelector('[data-pw="add-participant-button"]')!)
    fireEvent.click(container.querySelector('[data-pw="add-participant-item"]')!)
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to add participant'))
    expect(mockGetActiveParticipants).not.toHaveBeenCalled()
  })

  it('add participant submits via EntityAutocomplete', async () => {
    const participant = makeParticipant('p-new', 'new-u', 'newuser')
    const participants = [OWNER, participant]
    mockAddParticipant.mockResolvedValueOnce({ participant, participants })
    const onParticipantsChange = vi.fn<(participants: DirectMessageParticipant[]) => void>()
    const { container, rerender } = renderPanel({ onParticipantsChange })
    fireEvent.click(container.querySelector('[data-pw="add-participant-button"]')!)
    fireEvent.click(container.querySelector('[data-pw="add-participant-item"]')!)
    await waitFor(() => {
      expect(mockAddParticipant).toHaveBeenCalledWith('conv-1', 'new-u')
      expect(onParticipantsChange).toHaveBeenCalledWith(participants)
    })
    rerender(
      <ParticipantsPanel
        {...defaults}
        onParticipantsChange={onParticipantsChange}
        initialParticipants={participants}
      />,
    )
    expect(container.textContent).not.toContain('memberuser')
    expect(container.textContent).toContain('newuser')
  })

  it('owner sees policy toggle buttons', () => {
    const { container } = renderPanel()
    expect(container.querySelector('[data-pw="policy-owner-only"]')).not.toBeNull()
    expect(container.querySelector('[data-pw="policy-all-members"]')).not.toBeNull()
  })

  it('owner can change policy to all_members', async () => {
    mockUpdatePolicy.mockResolvedValueOnce(undefined)
    const { container } = renderPanel()
    fireEvent.click(container.querySelector('[data-pw="policy-all-members"]') as HTMLButtonElement)
    await waitFor(() => {
      expect(mockUpdatePolicy).toHaveBeenCalledWith('conv-1', 'all_members')
    })
  })

  it('cancel confirm-remove hides the confirm buttons', () => {
    const { container } = renderPanel()
    fireEvent.click(container.querySelector('[data-pw="remove-participant-button"]')!)
    expect(container.querySelector('[data-pw="confirm-remove-participant"]')).not.toBeNull()
    const [cancelBtn] = screen.getAllByText('Cancel')
    fireEvent.click(cancelBtn!)
    expect(container.querySelector('[data-pw="confirm-remove-participant"]')).toBeNull()
  })

  it('cancel add-form hides the autocomplete', () => {
    const { container } = renderPanel()
    fireEvent.click(
      container.querySelector('[data-pw="add-participant-button"]') as HTMLButtonElement,
    )
    expect(container.querySelector('[data-pw="add-participant-item"]')).not.toBeNull()
    const cancelBtns = screen.getAllByText('Cancel')
    fireEvent.click(cancelBtns.at(-1)!)
    expect(container.querySelector('[data-pw="add-participant-button"]')).not.toBeNull()
  })

  const signIn = [
    'You are signed out. Sign in from another tab, then try again here.',
    expect.objectContaining({ action: expect.anything() }),
  ]
  const reload = ['Could not refresh the participant list. Reload before sending a message.']
  it.each([
    ['remove', 401, [signIn]],
    ['refresh', 401, [signIn, reload]],
    ['refresh', 429, [['Too many requests. Please try again later.'], reload]],
  ] as const)('shows recovery for %s returning %i', async (step, status, messages) => {
    const code = status === 401 ? 'AUTH_REQUIRED' : 'RATE_LIMITED'
    const error = new ApiError('Failed', status, { code })
    if (step === 'remove') mockRemoveParticipant.mockRejectedValueOnce(error)
    else {
      mockRemoveParticipant.mockResolvedValueOnce(undefined)
      mockGetActiveParticipants.mockRejectedValueOnce(error)
    }
    render(<ErrorMessages />)
    confirmRemoval(renderPanel().container)
    await waitFor(() => expect(vi.mocked(toast.error).mock.calls).toEqual(messages))
    expect(screen.queryByText('@memberuser') === null).toBe(step === 'refresh')
  })
})
