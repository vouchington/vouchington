// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClientRequest } from '@vouchington/api-client'
import { clearInboxFixture, setInboxFixture } from '../mocks/client-api-instance'

const unread = '/api/v1/my/notifications/unread'
const notification = '/api/v1/my/notifications/notif-follow'

describe('Storybook inbox responses', () => {
  afterEach(() => {
    clearInboxFixture()
    vi.unstubAllGlobals()
  })

  it.each([
    ['mark read', (client: ClientRequest) => client.patch(notification, { is_read: true })],
    ['delete', (client: ClientRequest) => client.delete(notification)],
    ['read all', (client: ClientRequest) => client.post('/api/v1/my/notifications/read-all', {})],
  ] as const)(
    '%s updates subsequent reads and preserves the previous response',
    async (_action, act) => {
      const client = new ClientRequest()
      setInboxFixture()
      const before = await client.get(unread)
      await act(client)
      const after = await client.get(unread)
      expect(after).toMatchObject({
        unread_count: 0,
        unread_count_capped: false,
        results: [],
        actors: { 'user-alex': { username: 'alex' } },
      })
      expect(after).toHaveProperty('notifications', {})
      expect(before).toMatchObject({
        unread_count: 1,
        unread_count_capped: false,
        results: [{ id: 'notif-follow' }],
        notifications: { 'notif-follow': { id: 'notif-follow' } },
      })
      setInboxFixture()
      await expect(client.get(unread)).resolves.toEqual(before)
    },
  )

  it('delegates unread requests after teardown', async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValue(Response.json({ delegated: true }))
    vi.stubGlobal('fetch', fetch)
    setInboxFixture()
    clearInboxFixture()
    await expect(new ClientRequest().get(unread)).resolves.toEqual({ delegated: true })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
