import { getWebLocalizationBatchClient } from '@/lib/api/client/localization'
import { webSelectorsForPath } from '../localization-selectors'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type RouteMessagesCache = typeof import('../route-messages-cache')
let getRouteMessagesPromise: RouteMessagesCache['getRouteMessagesPromise']
let invalidateRouteMessages: RouteMessagesCache['invalidateRouteMessages']
let seedRouteMessages: RouteMessagesCache['seedRouteMessages']

const mockLoadMessages = vi.mocked(getWebLocalizationBatchClient)

describe('route message cache behavior', () => {
  beforeEach(async () => {
    // Bootstrap legitimately warms the shared cache. Re-evaluate the real module
    // so each cold-load case gets its own cache without altering bootstrap behavior.
    vi.resetModules()
    const cache = await vi.importActual<RouteMessagesCache>('../route-messages-cache')
    getRouteMessagesPromise = cache.getRouteMessagesPromise
    seedRouteMessages = cache.seedRouteMessages
    invalidateRouteMessages = cache.invalidateRouteMessages
    mockLoadMessages.mockReset()
  })

  it('keeps destination route loads separate within one locale', async () => {
    mockLoadMessages.mockResolvedValueOnce({
      contract: 'v1',
      revision: 'home',
      ttlSeconds: 60,
      messages: { 'nav.home': 'Home' },
    })
    mockLoadMessages.mockResolvedValueOnce({
      contract: 'v1',
      revision: 'notifications',
      ttlSeconds: 60,
      messages: { 'extracted.my.notifications.heading': 'Notifications' },
    })

    await expect(getRouteMessagesPromise('en', '/')).resolves.toEqual({
      nav: { home: 'Home' },
    })
    await expect(getRouteMessagesPromise('en', '/my/notifications')).resolves.toEqual({
      extracted: { my: { notifications: { heading: 'Notifications' } } },
    })
    expect(mockLoadMessages).toHaveBeenNthCalledWith(1, 'en', webSelectorsForPath('/'))
    expect(mockLoadMessages).toHaveBeenNthCalledWith(
      2,
      'en',
      webSelectorsForPath('/my/notifications'),
    )
  })

  it('reuses a seeded catalog for different slugs with the same selectors', async () => {
    seedRouteMessages('en', '/communities/one', { nav: { home: 'Seeded' } })
    await expect(getRouteMessagesPromise('en', '/communities/two')).resolves.toEqual({
      nav: { home: 'Seeded' },
    })
    expect(mockLoadMessages).not.toHaveBeenCalled()
  })

  it('retries a failed selector batch from another slug and coalesces concurrent requests', async () => {
    mockLoadMessages.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      contract: 'v1',
      revision: 'refreshed',
      ttlSeconds: 60,
      messages: { 'nav.home': 'Refreshed' },
    })
    await expect(getRouteMessagesPromise('en', '/communities/one')).rejects.toThrow('offline')
    invalidateRouteMessages('en', '/communities/two')
    const catalogs = await Promise.all([
      getRouteMessagesPromise('en', '/communities/one'),
      getRouteMessagesPromise('en', '/communities/three'),
    ])
    expect(mockLoadMessages).toHaveBeenCalledTimes(2)
    expect(catalogs).toEqual([{ nav: { home: 'Refreshed' } }, { nav: { home: 'Refreshed' } }])
  })

  it('seeds only the selected locale and selector set', async () => {
    mockLoadMessages.mockResolvedValue({
      contract: 'v1',
      revision: 'other',
      ttlSeconds: 60,
      messages: { 'nav.home': 'Other route' },
    })
    seedRouteMessages('en', '/my/settings', { nav: { home: 'Seeded' } })

    await expect(getRouteMessagesPromise('en', '/my/settings')).resolves.toEqual({
      nav: { home: 'Seeded' },
    })
    await expect(getRouteMessagesPromise('en', '/my/profile')).resolves.toEqual({
      nav: { home: 'Other route' },
    })
    await expect(getRouteMessagesPromise('es', '/my/settings')).resolves.toEqual({
      nav: { home: 'Other route' },
    })
    expect(mockLoadMessages.mock.calls).toEqual([
      ['en', expect.any(Array)],
      ['es', expect.any(Array)],
    ])
  })
})
