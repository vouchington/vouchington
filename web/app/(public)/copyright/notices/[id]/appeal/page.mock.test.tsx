import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/copyright/participant-notice-access'), () => ({
  getPosterResponseNotice: vi.fn<VitestLooseMock>(),
  getComplaintNotice: vi.fn<VitestLooseMock>(),
}))

import { getPosterResponseNotice } from '@/lib/copyright/participant-notice-access'
import { generateMetadata } from './page'

const params = { params: Promise.resolve({ id: 'notice-1' }) }

describe('appeal page metadata', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('titles the page only for a poster who can respond', async () => {
    vi.mocked(getPosterResponseNotice).mockResolvedValue({ respondable_target_ids: ['t'] } as never)
    expect(await generateMetadata(params)).toMatchObject({
      title: 'Appeal copyright action',
      robots: { index: false },
    })
    vi.mocked(getPosterResponseNotice).mockResolvedValue(null)
    expect(await generateMetadata(params)).toEqual({})
  })
})
