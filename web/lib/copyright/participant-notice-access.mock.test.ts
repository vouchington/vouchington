import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/copyright-notices'), () => ({
  getCopyrightParticipantNoticeServer: vi.fn<VitestLooseMock>(),
}))

import { getCopyrightParticipantNoticeServer } from '@/lib/api/server/copyright-notices'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getComplaintNotice, getPosterResponseNotice } from './participant-notice-access'

const mockNotice = vi.mocked(getCopyrightParticipantNoticeServer)

describe('participant notice access', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireCurrentUser).mockResolvedValue({} as never)
  })

  it('gives a poster with respondable targets the US notice', async () => {
    const notice = {
      viewer_role: 'poster',
      jurisdiction: 'us_dmca',
      respondable_target_ids: ['target-1'],
    }
    mockNotice.mockResolvedValue(notice as never)
    expect(await getPosterResponseNotice('n1')).toBe(notice)
  })

  it.each([
    null,
    { viewer_role: 'claimant', jurisdiction: 'us_dmca', respondable_target_ids: ['t'] },
    { viewer_role: 'poster', jurisdiction: 'eu_dsa', respondable_target_ids: ['t'] },
    { viewer_role: 'poster', jurisdiction: 'us_dmca', respondable_target_ids: [] },
  ])('refuses the poster response for %j', async notice => {
    mockNotice.mockResolvedValue(notice as never)
    expect(await getPosterResponseNotice('n1')).toBeNull()
  })

  it('gives the EU notice only when a complaint can be submitted', async () => {
    const notice = { jurisdiction: 'eu_dsa', eu: { complaint: { can_submit: true } } }
    mockNotice.mockResolvedValue(notice as never)
    expect(await getComplaintNotice('n1')).toBe(notice)
    mockNotice.mockResolvedValue({
      jurisdiction: 'eu_dsa',
      eu: { complaint: { can_submit: false } },
    } as never)
    expect(await getComplaintNotice('n1')).toBeNull()
    mockNotice.mockResolvedValue({ jurisdiction: 'us_dmca' } as never)
    expect(await getComplaintNotice('n1')).toBeNull()
  })

  it('redirects a signed-out viewer before fetching the notice', async () => {
    vi.mocked(requireCurrentUser).mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(getPosterResponseNotice('n1')).rejects.toThrow('NEXT_REDIRECT')
    await expect(getComplaintNotice('n1')).rejects.toThrow('NEXT_REDIRECT')
    expect(mockNotice).not.toHaveBeenCalled()
  })
})
