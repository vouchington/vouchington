import { describe, expect, it, vi } from 'vitest'

vi.mock(
  import('../instance'),
  () =>
    ({
      clientApi: { patch: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('../instance'),
)

import { clientApi } from '../instance'
import { rejectPost } from '../community-post-decisions'

describe('community post rejection client', () => {
  it.each([
    {
      sends: 'a moderator reason',
      rejection: { isStaff: false, text: 'Off topic' },
      body: { reason: 'Off topic' },
    },
    {
      sends: 'an empty moderator reason',
      rejection: { isStaff: false, text: '' },
      body: { reason: '' },
    },
    {
      sends: 'a staff private note',
      rejection: { isStaff: true, text: 'Repeat spam account' },
      body: { reason_code: 'staff_rejected', private_note: 'Repeat spam account' },
    },
    {
      sends: 'no staff note when it is blank',
      rejection: { isStaff: true, text: '  ' },
      body: { reason_code: 'staff_rejected' },
    },
  ])('sends $sends', async ({ rejection, body }) => {
    const mockPatch = vi.mocked(clientApi.patch).mockClear().mockResolvedValue(undefined)

    await rejectPost('test-community', 'post-id', rejection)

    expect(mockPatch.mock.calls).toEqual([
      ['/api/v1/communities/test-community/posts/post-id', { status: 'rejected', ...body }],
    ])
  })
})
