import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: {
        get: vi.fn<VitestLooseMock>(),
        post: vi.fn<VitestLooseMock>(),
        patch: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)

import { clientApi } from '@/lib/api/client/instance'
import {
  getModmailInboxClient,
  openModmailThread,
  openModmailThreadForReport,
  getModmailThreadClient,
  getModmailMessagesClient,
  sendModmailMessage,
  resolveModmailThread,
} from '@/lib/api/client/modmail'

const mockGet = vi.mocked(clientApi.get)
const mockPost = vi.mocked(clientApi.post)
const mockPatch = vi.mocked(clientApi.patch)

describe('modmail client api helpers', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('getModmailInboxClient', () => {
    it('GETs /api/v1/communities/:slug/modmail', async () => {
      const response = { results: [], page_info: { has_next_page: false, end_cursor: null } }
      mockGet.mockResolvedValueOnce(response)

      const result = await getModmailInboxClient('my-community')

      expect(mockGet).toHaveBeenCalledWith('/api/v1/communities/my-community/modmail')
      expect(result).toBe(response)
    })

    it('URL-encodes special characters in the community slug', async () => {
      mockGet.mockResolvedValueOnce({
        results: [],
        page_info: { has_next_page: false, end_cursor: null },
      })

      await getModmailInboxClient('my community')

      expect(mockGet).toHaveBeenCalledWith('/api/v1/communities/my%20community/modmail')
    })
  })

  describe('openModmailThread', () => {
    it('POSTs to /api/v1/communities/:slug/modmail with empty body when no subjectUserId', async () => {
      const thread = { id: 'thread-1', community_id: 'comm-1' }
      mockPost.mockResolvedValueOnce({ thread })

      const result = await openModmailThread('my-community')

      expect(mockPost).toHaveBeenCalledWith('/api/v1/communities/my-community/modmail', {})
      expect(result).toEqual({ thread })
    })

    it('POSTs with subject_user_id when provided', async () => {
      const thread = { id: 'thread-2', community_id: 'comm-1', subject_user_id: 'user-abc' }
      mockPost.mockResolvedValueOnce({ thread })

      await openModmailThread('my-community', 'user-abc')

      expect(mockPost).toHaveBeenCalledWith('/api/v1/communities/my-community/modmail', {
        subject_user_id: 'user-abc',
      })
    })
  })

  describe('getModmailThreadClient', () => {
    it('fetches the current resolution state using the encoded community slug', async () => {
      const thread = { id: 'conv-1', resolved_at: '2026-12-26T12:00:00Z' }
      mockGet.mockResolvedValueOnce({ thread })

      const result = await getModmailThreadClient('my community', 'conv-1')

      expect(mockGet).toHaveBeenCalledWith('/api/v1/communities/my%20community/modmail/conv-1')
      expect(result).toEqual({ thread })
    })
  })

  describe('getModmailMessagesClient', () => {
    it('GETs /api/v1/communities/:slug/modmail/:conversationId/messages', async () => {
      const response = {
        results: [],
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      }
      mockGet.mockResolvedValueOnce(response)

      const result = await getModmailMessagesClient('my-community', 'conv-1')

      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/modmail/conv-1/messages',
        { searchParams: undefined },
      )
      expect(result).toBe(response)
    })
  })

  describe('sendModmailMessage', () => {
    it('POSTs to /api/v1/communities/:slug/modmail/:conversationId/messages with text', async () => {
      const message = { id: 'msg-1', body_text: 'Hello' }
      mockPost.mockResolvedValueOnce({ message })

      const result = await sendModmailMessage('my-community', 'conv-1', 'Hello', 'send-key')

      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/communities/my-community/modmail/conv-1/messages',
        { text: 'Hello' },
        { headers: { 'Idempotency-Key': 'send-key' } },
      )
      expect(result).toEqual({ message })
    })
  })

  describe('resolveModmailThread', () => {
    it('PATCHes /api/v1/communities/:slug/modmail/:conversationId with resolved true', async () => {
      const thread = { id: 'conv-1', resolved_at: '2026-01-01T00:00:00Z' }
      mockPatch.mockResolvedValueOnce({ thread })

      await resolveModmailThread('my-community', 'conv-1')

      expect(mockPatch).toHaveBeenCalledWith('/api/v1/communities/my-community/modmail/conv-1', {
        resolved: true,
      })
    })
  })

  describe('openModmailThreadForReport', () => {
    beforeEach(() => {
      mockPost.mockResolvedValue({ thread: { id: 'thread-1' } })
    })

    it('POSTs to the correct URL', async () => {
      await openModmailThreadForReport('test-community', 'report-1')
      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/communities/test-community/reports/report-1/modmail',
        {},
      )
    })

    it('URL-encodes special characters in communitySlug', async () => {
      await openModmailThreadForReport('my community', 'report-1')
      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/communities/my%20community/reports/report-1/modmail',
        {},
      )
    })

    it('URL-encodes special characters in reportId', async () => {
      await openModmailThreadForReport('test-community', 'report/special')
      expect(mockPost).toHaveBeenCalledWith(
        '/api/v1/communities/test-community/reports/report%2Fspecial/modmail',
        {},
      )
    })
  })
})
