import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: { get: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { getRandomLink } from '../random-link'

describe('random link client', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('leaves out an empty query and a missing previous pick', async () => {
    await getRandomLink('community', '')
    expect(clientApi.get).toHaveBeenCalledExactlyOnceWith('/api/v1/web-search/random', {
      searchParams: { scope: 'community' },
    })
  })

  it('sends the query and the previous pick', async () => {
    await getRandomLink('following', 'tea', 'url-1')
    expect(clientApi.get).toHaveBeenCalledExactlyOnceWith('/api/v1/web-search/random', {
      searchParams: { scope: 'following', query: 'tea', previous: 'url-1' },
    })
  })
})
