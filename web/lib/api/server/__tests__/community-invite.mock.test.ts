import { describe, it, vi } from 'vitest'
import { expectApiWrapperCall } from '@/test-helpers/api-wrapper'
import { previewCommunityInvite } from '../community-invite'
import { serverApi } from '../instance'

vi.mock(
  import('../instance'),
  () =>
    ({
      serverApi: { post: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('../instance'),
)

describe('community invitation preview', () => {
  it('sends the invitation token in the request body and returns the name', async () => {
    await expectApiWrapperCall({
      mock: vi.mocked(serverApi.post),
      response: { name: 'Makers' },
      call: () => previewCommunityInvite('id-invitation'),
      expectedArgs: ['/api/v1/communities/invite-previews', { token: 'id-invitation' }],
    })
  })
})
