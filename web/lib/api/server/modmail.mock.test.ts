import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getModmailInboxServer,
  getModmailThreadServer,
  getModmailThreadMessagesServer,
} from './modmail'

const { mockGet, mockReturnNullForMissingEntity } = vi.hoisted(() => ({
  mockGet: vi.fn<VitestLooseMock>(),
  mockReturnNullForMissingEntity: vi.fn<VitestLooseMock>((p: unknown) => p),
}))

vi.mock(
  import('./instance'),
  () =>
    ({
      serverApi: {
        get: mockGet,
      },
    }) as unknown as typeof import('./instance'),
)

vi.mock(import('@vouchington/api-client'), async importOriginal => ({
  ...(await importOriginal()),
  returnNullForMissingEntity: mockReturnNullForMissingEntity,
}))

describe('modmail server api helpers', () => {
  beforeEach(() => {
    mockGet.mockReset()
    mockReturnNullForMissingEntity.mockReset()
    mockReturnNullForMissingEntity.mockImplementation((p: unknown) => p)
    mockGet.mockResolvedValue({
      results: [],
      page_info: { has_next_page: false, end_cursor: null },
    })
  })

  describe('getModmailInboxServer', () => {
    it('calls serverApi.get with the correct modmail endpoint', async () => {
      await getModmailInboxServer('test-slug')
      expect(mockGet).toHaveBeenCalledWith('/api/v1/communities/test-slug/modmail', undefined)
    })

    it('encodes the community slug in the URL', async () => {
      await getModmailInboxServer('my community')
      expect(mockGet).toHaveBeenCalledWith('/api/v1/communities/my%20community/modmail', undefined)
    })

    it('forwards options to serverApi.get', async () => {
      const opts = { headers: { Authorization: 'Bearer token' } }
      await getModmailInboxServer('test-slug', opts)
      expect(mockGet).toHaveBeenCalledWith('/api/v1/communities/test-slug/modmail', opts)
    })
  })

  describe('getModmailThreadServer', () => {
    beforeEach(() => {
      mockGet.mockResolvedValue({ thread: { id: '019f0000-0000-7000-8000-000000000001' } })
    })

    it('calls serverApi.get with thread endpoint and wraps with returnNullForMissingEntity', async () => {
      await getModmailThreadServer('test-slug', '019f0000-0000-7000-8000-000000000001')
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/test-slug/modmail/019f0000-0000-7000-8000-000000000001',
        undefined,
      )
      expect(mockReturnNullForMissingEntity).toHaveBeenCalled()
    })

    it('encodes the community slug', async () => {
      await getModmailThreadServer('my community', '019f0000-0000-7000-8000-000000000001')
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/my%20community/modmail/019f0000-0000-7000-8000-000000000001',
        undefined,
      )
    })
  })

  describe('getModmailThreadMessagesServer', () => {
    it('calls serverApi.get with messages endpoint and wraps with returnNullForMissingEntity', async () => {
      await getModmailThreadMessagesServer('test-slug', '019f0000-0000-7000-8000-000000000001')
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/test-slug/modmail/019f0000-0000-7000-8000-000000000001/messages',
        undefined,
      )
      expect(mockReturnNullForMissingEntity).toHaveBeenCalled()
    })

    it('encodes the community slug', async () => {
      await getModmailThreadMessagesServer('my community', '019f0000-0000-7000-8000-000000000001')
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/communities/my%20community/modmail/019f0000-0000-7000-8000-000000000001/messages',
        undefined,
      )
    })
  })
})
