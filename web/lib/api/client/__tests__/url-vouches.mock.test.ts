import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: { patch: vi.fn<VitestLooseMock>(), post: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { editVouchNote, vouchForLink } from '../url-vouches'

describe('url vouches client', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('submits a public note and can clear it separately', async () => {
    await vouchForLink('https://example.com', 'Reason')
    expect(clientApi.post).toHaveBeenCalledWith('/api/v1/my/url-vouches', {
      url: 'https://example.com',
      note: 'Reason',
    })
    await editVouchNote('page', null)
    expect(clientApi.patch).toHaveBeenCalledWith('/api/v1/my/url-vouches/page/note', { note: null })
  })
  it('submits the pasted link to the vouch endpoint', async () => {
    await vouchForLink('https://example.com/guide?a=1')
    expect(clientApi.post).toHaveBeenCalledExactlyOnceWith('/api/v1/my/url-vouches', {
      url: 'https://example.com/guide?a=1',
    })
  })
})
