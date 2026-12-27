import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clientApi } from '@/lib/api/client/instance'
import {
  deleteMyCard,
  deleteMyRewardsProgramPointValuation,
  deleteMyRewardsProgramStatus,
  deleteMySpendingCategory,
} from '../my'

type ClientApi = typeof import('@/lib/api/client/instance').clientApi

vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: { delete: vi.fn<ClientApi['delete']>() },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)

const mockedClientApi = vi.mocked(clientApi)
const topicId = '00000000-0000-7000-8000-000000000741'

describe.each([
  { name: 'card', remove: () => deleteMyCard(topicId) },
  { name: 'rewards status', remove: () => deleteMyRewardsProgramStatus(topicId) },
  { name: 'spending entry', remove: () => deleteMySpendingCategory(topicId) },
  { name: 'point valuation', remove: () => deleteMyRewardsProgramPointValuation(topicId) },
])('removing a $name', ({ remove }) => {
  beforeEach(() => vi.resetAllMocks())

  it('succeeds when it is already gone and fails on any other error', async () => {
    mockedClientApi.delete
      .mockRejectedValueOnce(new ApiError('Not found', 404))
      .mockRejectedValueOnce(new ApiError('Gateway timeout', 504))

    await expect(remove()).resolves.toBeUndefined()
    await expect(remove()).rejects.toMatchObject({ status: 504 })
  })
})
