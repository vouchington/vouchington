import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: {
        get: vi.fn<VitestLooseMock>(),
        post: vi.fn<VitestLooseMock>(),
        delete: vi.fn<VitestLooseMock>(),
        patch: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)

import { clientApi } from '@/lib/api/client/instance'
import {
  createDirectConversation,
  getActiveParticipants,
  getConversationParticipantPolicy,
  getMyMessagesClient,
  getDirectMessageThreadClient,
  sendDirectMessage,
  addConversationParticipant,
  removeConversationParticipant,
  updateConversationParticipantPolicy,
} from '@/lib/api/client/messages'

const mockGet = vi.mocked(clientApi.get)
const mockPost = vi.mocked(clientApi.post)
const mockDelete = vi.mocked(clientApi.delete)
const mockPatch = vi.mocked(clientApi.patch)

describe('messages client api helpers', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('createDirectConversation', () => {
    it('POSTs to /api/v1/my/messages with user_ids array', async () => {
      const conversation = { id: 'conv-1', channel_type: 'direct_message' }
      mockPost.mockResolvedValueOnce({ conversation })

      const result = await createDirectConversation(['user-123'], 'group-key')

      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/my/messages',
        { user_ids: ['user-123'] },
        { headers: { 'Idempotency-Key': 'group-key' } },
      )
      expect(result).toEqual({ conversation })
    })
  })

  describe('addConversationParticipant', () => {
    it('POSTs to /api/v1/my/messages/:id/participants with user_id', async () => {
      const participant = { id: 'part-1', user_id: 'user-456', role: 'member' }
      mockPost.mockResolvedValueOnce({ participant, participants: [participant] })

      const result = await addConversationParticipant('conv-abc', 'user-456')

      expect(mockPost).toHaveBeenCalledWith('/api/v1/my/messages/conv-abc/participants', {
        user_id: 'user-456',
      })
      expect(result).toEqual({ participant, participants: [participant] })
    })
  })

  it('reads every active participant when the runtime page size is reduced', async () => {
    mockGet.mockResolvedValueOnce({
      results: [{ id: 'owner' }],
      page_info: { has_next_page: true, end_cursor: 'next' },
    })
    mockGet.mockResolvedValueOnce({
      results: [{ id: 'member' }],
      page_info: { has_next_page: false, end_cursor: null },
    })
    expect(await getActiveParticipants('conv-abc')).toEqual([{ id: 'owner' }, { id: 'member' }])
    expect(mockGet).toHaveBeenLastCalledWith('/api/v1/my/messages/conv-abc/participants', {
      searchParams: { limit: 50, after: 'next' },
    })
  })

  it('rejects an incomplete roster when continuation is missing', async () => {
    mockGet.mockResolvedValueOnce({
      results: [{ id: 'owner' }],
      page_info: { has_next_page: true, end_cursor: null },
    })
    await expect(getActiveParticipants('conv-abc')).rejects.toThrow(
      'Incomplete group conversation roster',
    )
  })

  describe('removeConversationParticipant', () => {
    it('DELETEs /api/v1/my/messages/:id/participants/:userId', async () => {
      mockDelete.mockResolvedValueOnce(undefined)

      await removeConversationParticipant('conv-abc', 'user-456')

      expect(mockDelete).toHaveBeenCalledWith('/api/v1/my/messages/conv-abc/participants/user-456')
    })
  })

  describe('updateConversationParticipantPolicy', () => {
    it('PATCHes /api/v1/my/messages/:id with policy', async () => {
      mockPatch.mockResolvedValueOnce({ participant_add_policy: 'all_members' })

      const result = await updateConversationParticipantPolicy('conv-abc', 'all_members')

      expect(mockPatch).toHaveBeenCalledWith('/api/v1/my/messages/conv-abc', {
        participant_add_policy: 'all_members',
      })
      expect(result).toEqual({ participant_add_policy: 'all_members' })
    })
  })

  describe('getMyMessagesClient', () => {
    it('GETs /api/v1/my/messages', async () => {
      const response = {
        results: [],
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      }
      mockGet.mockResolvedValueOnce(response)

      const result = await getMyMessagesClient()

      expect(mockGet).toHaveBeenCalledWith('/api/v1/my/messages', {
        searchParams: { limit: 50, after: undefined },
      })
      expect(result).toBe(response)
    })
  })

  describe('getDirectMessageThreadClient', () => {
    it('GETs /api/v1/my/messages/:id/messages', async () => {
      const response = {
        results: [],
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      }
      mockGet.mockResolvedValueOnce(response)

      const result = await getDirectMessageThreadClient('conv-abc')

      expect(mockGet).toHaveBeenCalledWith('/api/v1/my/messages/conv-abc/messages', {
        searchParams: { limit: 50, after: undefined },
      })
      expect(result).toBe(response)
    })

    it('forwards the opaque after cursor and requested limit', async () => {
      mockGet.mockResolvedValueOnce({
        results: [],
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      })

      await getDirectMessageThreadClient('conv-abc', { after: 'opaque-cursor', limit: 25 })

      expect(mockGet).toHaveBeenCalledWith('/api/v1/my/messages/conv-abc/messages', {
        searchParams: { limit: 25, after: 'opaque-cursor' },
      })
    })
  })

  it('reads the current add policy for a conversation', async () => {
    mockGet.mockResolvedValueOnce({ conversation: { participant_add_policy: 'owner_only' } })
    await expect(getConversationParticipantPolicy('group')).resolves.toBe('owner_only')
    expect(mockGet).toHaveBeenCalledWith('/api/v1/my/messages/group')
  })

  describe('sendDirectMessage', () => {
    it('POSTs to /api/v1/my/messages/:id/messages with text', async () => {
      const message = {
        id: 'msg-1',
        conversation_id: 'conv-abc',
        body_text: 'Hello!',
        created_at: '2026-01-01T00:00:00Z',
      }
      mockPost.mockResolvedValueOnce({ message })

      const result = await sendDirectMessage('conv-abc', 'Hello!', 'send-key', ['user-1'])

      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/my/messages/conv-abc/messages',
        { text: 'Hello!', expected_recipient_ids: ['user-1'] },
        { headers: { 'Idempotency-Key': 'send-key' } },
      )
      expect(result).toEqual({ message })
    })
  })
})
