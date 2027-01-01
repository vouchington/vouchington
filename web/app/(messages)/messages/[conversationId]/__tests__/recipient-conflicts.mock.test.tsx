import { mockOnError } from '@/test-helpers/app/messages/message-clients.mock-support'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { ApiError } from '@vouchington/api-client'
import { act, renderHook, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, beforeEach, it, expect, vi } from 'vitest'
import { publicUsers } from '@/storybook/entities/fixtures/users'
import { useParticipantRoster } from '@/components/messages/use-participant-roster'
import { DirectMessageComposeForm } from '../direct-message-compose-form'

const { send, add, getRoster, getPolicy } = vi.hoisted(() => ({
  send: vi.fn<VitestLooseMock>(),
  add: vi.fn<VitestLooseMock>(),
  getRoster: vi.fn<VitestLooseMock>(),
  getPolicy: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/messages'), () => ({
  sendDirectMessage: send,
  addConversationParticipant: add,
  getActiveParticipants: getRoster,
  getConversationParticipantPolicy: getPolicy,
}))

const participant = {
  id: 'member',
  conversation_id: 'group',
  user_id: 'recipient',
  role: 'member',
  created_at: '2026-01-01T00:00:00Z',
}
const conflict = new ApiError('Recipients changed', 412)

describe('changed message recipients', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  function sendDraft() {
    const onParticipantsChange = vi.fn<VitestLooseMock>()
    render(
      <DirectMessageComposeForm
        onSent={vi.fn<() => Promise<void>>().mockResolvedValue(undefined)}
        conversationId='group'
        currentUserId='sender'
        recipientIds={['old']}
        setMessages={vi.fn<VitestLooseMock>()}
        onParticipantsChange={onParticipantsChange}
      />,
    )
    const input = screen.getByRole('textbox', { name: 'Direct message' })
    fireEvent.change(input, { target: { value: 'My draft' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    return { input, onParticipantsChange }
  }

  it('restores a rejected draft and shows the new recipients without resending', async () => {
    send.mockRejectedValueOnce(conflict)
    getRoster.mockResolvedValueOnce([participant])
    const { input, onParticipantsChange } = sendDraft()
    await waitFor(() => expect(onParticipantsChange).toHaveBeenCalledWith([participant]))
    expect(input).toHaveValue('My draft')
    expect(send).toHaveBeenCalledTimes(1)
    expect(mockOnError).toHaveBeenCalledWith(conflict, {
      fallback: 'The recipients changed. Review the list before sending again.',
      useServerMessage: false,
    })
  })

  it('keeps the draft and warns the sender if recipients cannot be refreshed', async () => {
    send.mockRejectedValueOnce(conflict)
    const failure = new Error('offline')
    getRoster.mockRejectedValueOnce(failure)
    const { input, onParticipantsChange } = sendDraft()
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(failure, {
        fallback: 'Could not refresh the participant list. Reload before sending a message.',
        useServerMessage: false,
      }),
    )
    expect(input).toHaveValue('My draft')
    expect(onParticipantsChange).not.toHaveBeenCalled()
  })

  it('keeps the original refusal when the conversation still has a recipient', async () => {
    const refusal = new ApiError('Access denied', 403)
    send.mockRejectedValueOnce(refusal)
    getRoster.mockResolvedValueOnce([participant])
    const { input, onParticipantsChange } = sendDraft()
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(refusal, { fallback: 'Failed to send message' }),
    )
    expect(input).toHaveValue('My draft')
    expect(onParticipantsChange).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('does not assume an empty group if the roster request also fails', async () => {
    const refusal = new ApiError('Access denied', 403)
    send.mockRejectedValueOnce(refusal)
    getRoster.mockRejectedValueOnce(new Error('Offline'))
    const { input, onParticipantsChange } = sendDraft()
    await waitFor(() =>
      expect(mockOnError).toHaveBeenCalledWith(refusal, { fallback: 'Failed to send message' }),
    )
    expect(input).toHaveValue('My draft')
    expect(onParticipantsChange).not.toHaveBeenCalled()
  })

  function useRoster() {
    return useParticipantRoster({
      conversationId: 'group',
      currentUserId: 'sender',
      isOwner: false,
      initialParticipantAddPolicy: 'all_members',
      initialParticipants: [],
    })
  }

  it('rechecks permission and membership after a refused addition', async () => {
    add.mockRejectedValueOnce(new ApiError('Access denied', 403))
    getRoster.mockResolvedValueOnce([participant])
    getPolicy.mockResolvedValueOnce('owner_only')
    const { result } = renderHook(useRoster)
    expect(result.current.canAdd).toBe(true)
    await act(async () => result.current.handleAddParticipant(publicUsers[0]!))
    expect(getPolicy).toHaveBeenCalledWith('group')
    expect(result.current.canAdd).toBe(false)
    expect(result.current.participants).toEqual([participant])
  })

  it('preserves membership and reports a failed refresh after a duplicate add', async () => {
    add.mockRejectedValueOnce(new ApiError('Duplicate', 409))
    const failure = new Error('offline')
    getRoster.mockResolvedValueOnce([participant])
    getPolicy.mockRejectedValueOnce(failure)
    const { result } = renderHook(useRoster)
    await act(async () => result.current.handleAddParticipant(publicUsers[0]!))
    expect(mockOnError).toHaveBeenCalledWith(failure, {
      fallback: 'Could not refresh the participant list. Reload before sending a message.',
      useServerMessage: false,
    })
    expect(result.current.participants).toEqual([])
    expect(result.current.updating).toBe(false)
  })
})
