import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as httpDispatchers from '@modules/utils/http'
import { apiEgressProxyConfig } from '@services/api-egress-proxy'
import {
  closeScopedDynamicConfigContext,
  overrideDynamicConfigFieldsForTest,
} from '@voucha/test-helpers/dynamic-config'
import { getIpv6VerificationHosts } from './verify-ipv6-egress-host-checks.mts'
import { runIpv6EgressTask } from './verify-ipv6-egress-task.mts'

const resolve6 = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock<typeof import('node:dns/promises')>(import('node:dns/promises'), async importOriginal => ({
  ...(await importOriginal()),
  resolve4: async () => [],
  resolve6,
}))
vi.mock<typeof import('node:os')>(import('node:os'), async importOriginal => ({
  ...(await importOriginal()),
  networkInterfaces: () =>
    ({ eth0: [{ address: '2001:db8::1', family: 'IPv6', internal: false }] }) as never,
}))
function setProxyRoutes(enabled: boolean): void {
  const fields = Object.keys(apiEgressProxyConfig.getFields()).map(field => [field, enabled])
  overrideDynamicConfigFieldsForTest(apiEgressProxyConfig, Object.fromEntries(fields))
}

describe('runIpv6EgressTask', () => {
  beforeAll(async () => {
    await apiEgressProxyConfig.waitForInitialization()
    apiEgressProxyConfig.unsubscribe()
  })

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    resolve6.mockReset().mockResolvedValue(['2001:db8::2'])
    vi.spyOn(httpDispatchers, 'getExternalFetch').mockReturnValue(
      async () => new Response(null, { status: 200 }),
    )
    setProxyRoutes(true)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  afterAll(async () => {
    await closeScopedDynamicConfigContext([apiEgressProxyConfig])
  })

  it('succeeds when every host is reachable and every proxy route is enabled', async () => {
    await expect(runIpv6EgressTask()).resolves.toBe(0)
    expect(console.error).not.toHaveBeenCalled()
  })

  it('fails and names a host that has no IPv6 address', async () => {
    resolve6.mockResolvedValueOnce([])

    await expect(runIpv6EgressTask()).resolves.toBe(1)
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(getIpv6VerificationHosts()[0]!),
    )
  })

  it('fails when every host is reachable but the proxy routes are disabled', async () => {
    setProxyRoutes(false)

    await expect(runIpv6EgressTask()).resolves.toBe(1)
  })
})
