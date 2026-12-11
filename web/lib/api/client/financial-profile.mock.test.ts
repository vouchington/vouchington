import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getMyFinancialProfileClient,
  saveApprovedExperienceToProfile,
  updateMyFinancialProfile,
} from './financial-profile'
import { clientApi } from './instance'

vi.mock(
  import('./instance'),
  () =>
    ({
      clientApi: {
        get: vi.fn<typeof clientApi.get>(),
        put: vi.fn<typeof clientApi.put>(),
      },
    }) as unknown as typeof import('./instance'),
)

describe('financial profile client', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('requests the member profile when a subject has been selected', async () => {
    const response = { financial_profile: null }
    vi.mocked(clientApi.get).mockResolvedValueOnce(response)
    await expect(getMyFinancialProfileClient('member-1')).resolves.toEqual(response)
    expect(clientApi.get).toHaveBeenCalledWith('/api/v1/my/financial-profile', {
      searchParams: { subject_individual_id: 'member-1' },
    })
  })

  it('uses the saved experience for a profile update', async () => {
    await updateMyFinancialProfile({ credit_score_range: '670-739' }, 'experience-1')
    expect(clientApi.put).toHaveBeenCalledWith(
      '/api/v1/my/financial-profile?experience_post_id=experience-1',
      { credit_score_range: '670-739' },
    )
  })

  it('adds an approved card using the saved experience ID', async () => {
    await saveApprovedExperienceToProfile('experience-1')
    expect(clientApi.put).toHaveBeenCalledWith(
      '/api/v1/my/experience-profile-records/experience-1',
      {},
    )
  })
})
