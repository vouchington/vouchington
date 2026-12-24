import { describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: { patch: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { approvePost } from '../community-post-decisions'

describe('community post approval client', () => {
  it('approves the version of the post that was shown', async () => {
    const mockPatch = vi.mocked(clientApi.patch).mockResolvedValue(undefined)

    await approvePost('test-community', 'post-id', 'a'.repeat(64))
    await approvePost('test-community', 'post-id', 'a'.repeat(64), 'staff_approved')

    const path = '/api/v1/communities/test-community/posts/post-id'
    const body = { status: 'approved', review_version: 'a'.repeat(64) }
    expect(mockPatch.mock.calls).toEqual([
      [path, body],
      [path, { ...body, reason_code: 'staff_approved' }],
    ])
  })
})
