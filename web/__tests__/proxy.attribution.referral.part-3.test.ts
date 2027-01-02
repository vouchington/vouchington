import { logger } from '@ts-shared/utils/logger'
import {
  AUTH_ST_PAYLOAD,
  installProxyTestDoubles,
  makeRequest,
  mockAfter,
  mockDecodeSessionJwt,
  mockNextResponseNext,
  resetProxyTestDoubles,
} from '@/test-helpers/proxy-session.mock-support'

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import proxy from '../proxy'

describe('proxy attribution', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installProxyTestDoubles()
  })

  afterEach(() => {
    resetProxyTestDoubles()
  })

  it('omits utm from attribution body when no utm params present', async () => {
    mockDecodeSessionJwt.mockReturnValue({
      uid: null,
      did: 'did-1',
      sid: 'sid-1',
      exp: Math.floor(Date.now() / 1000) + 600,
    })
    await proxy(
      makeRequest({
        cookies: { dt: 'my-dt', st: 'my-st' },
        searchParams: { referrer: 'src123' },
      }) as any,
    )
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:2900/api/v1/attribution/referrer',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-cf-worker-secret': 'test-worker-secret',
        }),
        body: JSON.stringify({
          referrer: 'src123',
          landing_url: 'http://localhost/?referrer=src123',
        }),
      }),
    )
  })

  it('still serves the page when the attribution request fails', async () => {
    mockDecodeSessionJwt.mockReturnValue(AUTH_ST_PAYLOAD)
    const failure = new Error('connection refused')
    fetchMock.mockRejectedValue(failure)
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => {})
    onTestFinished(() => logged.mockRestore())

    await proxy(
      makeRequest({
        cookies: { dt: 'my-dt', st: 'my-st' },
        searchParams: { referrer: 'src123' },
      }) as any,
    )

    expect(mockNextResponseNext).toHaveBeenCalledTimes(1)
    // The mocked `after` returns the callback's promise.
    await mockAfter.mock.results[0]!.value
    expect(logged).toHaveBeenCalledWith('Attribution request failed', { err: failure })
  })
})
