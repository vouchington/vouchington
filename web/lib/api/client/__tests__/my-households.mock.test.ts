import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clientApi } from '@/lib/api/client/instance'
import {
  getHouseholdMembershipsClient,
  getHouseholdsClient,
  removeHouseholdMembership,
  setHouseholdFinancialAccess,
} from '../households'

type ClientApi = typeof import('@/lib/api/client/instance').clientApi

vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: {
        delete: vi.fn<ClientApi['delete']>(),
        get: vi.fn<ClientApi['get']>(),
        put: vi.fn<ClientApi['put']>(),
      },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)

const mockedClientApi = vi.mocked(clientApi)

describe('household client helpers', () => {
  beforeEach(() => vi.clearAllMocks())

  it('forwards typed household access and pagination parameters', async () => {
    mockedClientApi.get.mockResolvedValueOnce({ results: [] })
    await getHouseholdsClient({ access: 'member', after: 'next-household', limit: 25 })
    expect(mockedClientApi.get).toHaveBeenCalledWith('/api/v1/households', {
      searchParams: { access: 'member', after: 'next-household', limit: 25 },
    })
  })

  it('forwards membership pagination parameters', async () => {
    mockedClientApi.get.mockResolvedValueOnce({ results: [] })
    await getHouseholdMembershipsClient('household-1', { after: 'next-member', limit: 25 })
    expect(mockedClientApi.get).toHaveBeenCalledWith('/api/v1/households/household-1/memberships', {
      searchParams: { after: 'next-member', limit: 25 },
    })
  })
  it('encodes the household identifier as one membership-list path segment', async () => {
    mockedClientApi.get.mockResolvedValueOnce({ results: [] })

    await getHouseholdMembershipsClient('household ?#%')

    expect(mockedClientApi.get).toHaveBeenCalledWith(
      '/api/v1/households/household%20%3F%23%25/memberships',
      { searchParams: {} },
    )
  })

  it('encodes both identifiers as individual deletion path segments', async () => {
    mockedClientApi.delete.mockResolvedValueOnce(undefined)

    await removeHouseholdMembership('household ?#%', 'membership ?#%')

    expect(mockedClientApi.delete).toHaveBeenCalledWith(
      '/api/v1/households/household%20%3F%23%25/memberships/membership%20%3F%23%25',
    )
  })

  it('grants and withdraws the current user’s financial access on one path', async () => {
    await setHouseholdFinancialAccess('household ?', true)
    await setHouseholdFinancialAccess('household ?', false)

    const path = '/api/v1/households/household%20%3F/financial-access'
    expect(mockedClientApi.put).toHaveBeenCalledWith(path, {})
    expect(mockedClientApi.delete).toHaveBeenCalledWith(path)
  })

  it.each(['.', '..', String.raw`bad\segment`])(
    'rejects unsafe identifier %s',
    async identifier => {
      expect(() => getHouseholdMembershipsClient(identifier)).toThrow('Invalid identifier')
      expect(() => removeHouseholdMembership('household', identifier)).toThrow('Invalid identifier')
    },
  )
})
