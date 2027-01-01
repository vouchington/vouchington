import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: { post: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { vouchForLink } from '../url-vouches'

describe('url vouches client', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('submits the pasted link to the vouch endpoint', async () => {
    await vouchForLink('https://example.com/guide?a=1')
    expect(clientApi.post).toHaveBeenCalledExactlyOnceWith('/api/v1/my/url-vouches', {
      url: 'https://example.com/guide?a=1',
    })
  })
})
