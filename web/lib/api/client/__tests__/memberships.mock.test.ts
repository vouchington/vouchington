import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clientApi } from '@/lib/api/client/instance'
import type { MembershipResponseBody } from '@/types/api-responses'
import { fetchMembership } from '../memberships'

type ClientApi = typeof import('@/lib/api/client/instance').clientApi

vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: {
        get: vi.fn<ClientApi['get']>(),
      },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)

const mockedClientApi = vi.mocked(clientApi)

function makeMembershipOverview(): MembershipResponseBody {
  return {
    membership: null,
    sources: [],
    pending: { grants: 0, switches: [], verifications: [], financial_operations: [] },
    management: null,
  }
}

describe('memberships client helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('fetches current membership overview', async () => {
    const overview = makeMembershipOverview()
    mockedClientApi.get.mockResolvedValueOnce(overview)

    await expect(fetchMembership()).resolves.toEqual(overview)

    expect(mockedClientApi.get).toHaveBeenCalledWith('/api/v1/memberships/me', undefined)
  })

  it('forwards AbortSignal when fetching membership overview', async () => {
    const controller = new AbortController()
    const overview = makeMembershipOverview()
    mockedClientApi.get.mockResolvedValueOnce(overview)

    await fetchMembership({ signal: controller.signal })

    expect(mockedClientApi.get).toHaveBeenCalledWith('/api/v1/memberships/me', {
      signal: controller.signal,
    })
  })
})
