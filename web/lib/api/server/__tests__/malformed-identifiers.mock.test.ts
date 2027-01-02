import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGet } = vi.hoisted(() => ({
  mockGet: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('../instance'),
  () =>
    ({
      serverApi: {
        get: mockGet,
      },
    }) as unknown as typeof import('../instance'),
)

vi.mock<typeof import('react')>(import('react'), async importOriginal => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    cache: ((fn: (...args: never[]) => unknown) => fn) as unknown as typeof actual.cache,
  }
})

import { ApiError } from '@vouchington/api-client'
import { getHostname } from '../hostnames'
import { getList } from '../lists'
import { getPost } from '../posts'
import { getTopicRecommendation } from '../topic-recommendations'
import { getUrl } from '../urls'
import { getUserLandingPage } from '../user-landing-page'
import { getUserProfile } from '../users'

describe.each([
  ['getHostname', getHostname],
  ['getList', (id: string) => getList(id, 20)],
  ['getPost', getPost],
  ['getTopicRecommendation', getTopicRecommendation],
  ['getUrl', getUrl],
  ['getUserLandingPage', getUserLandingPage],
  ['getUserProfile', getUserProfile],
])('%s', (_name, read) => {
  beforeEach(() => {
    mockGet.mockReset()
  })

  it('returns null when the API rejects a malformed identifier', async () => {
    mockGet.mockRejectedValue(new ApiError('Invalid identifier', 422))

    await expect(read('not a real value')).resolves.toBeNull()
  })

  it('still throws when the API fails', async () => {
    const failure = new ApiError('Internal Server Error', 500)
    mockGet.mockRejectedValue(failure)

    await expect(read('example')).rejects.toBe(failure)
  })
})
