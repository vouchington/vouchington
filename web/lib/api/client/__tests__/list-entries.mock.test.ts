import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clientApi } from '@/lib/api/client/instance'
import {
  createMyCard,
  createMyRewardsProgramStatus,
  createMySpendingCategory,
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
      clientApi: { delete: vi.fn<ClientApi['delete']>(), post: vi.fn<ClientApi['post']>() },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)

const mockedClientApi = vi.mocked(clientApi)
const topicId = '00000000-0000-7000-8000-000000000741'

describe.each([
  { name: 'card', add: () => createMyCard({ card_topic_id: topicId }) },
  {
    name: 'rewards status',
    add: () => createMyRewardsProgramStatus({ rewards_program_status_topic_id: topicId }),
  },
  {
    name: 'spending entry',
    add: () =>
      createMySpendingCategory({
        spending_category_topic_id: topicId,
        amount: { amount: 100, currency: 'usd' },
      }),
  },
])('adding a $name', ({ add }) => {
  beforeEach(() => vi.resetAllMocks())

  it('reuses the key after a lost reply and takes a new one after a successful add', async () => {
    const { calls } = mockedClientApi.post.mock
    mockedClientApi.post
      .mockRejectedValueOnce(new Error('timed out'))
      .mockResolvedValue({} as never)

    await expect(add()).rejects.toThrow('timed out')
    await add()
    await add()

    expect(calls[0]?.[2]).toEqual({ headers: { 'Idempotency-Key': expect.any(String) } })
    expect(calls[1]).toEqual(calls[0])
    expect(calls[2]).not.toEqual(calls[0])
  })
})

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
