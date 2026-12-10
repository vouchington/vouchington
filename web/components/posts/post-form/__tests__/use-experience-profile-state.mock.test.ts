import { act, renderHook, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMyFinancialProfileClient } from '@/lib/api/client/financial-profile'
import type { FinancialProfile } from '@/types/my'
import type { StructuredDataState } from '../../experience-fields-state'
import { useExperienceProfileState } from '../use-experience-profile-state'

vi.mock(import('@/lib/api/client/financial-profile'), () => ({
  getMyFinancialProfileClient: vi.fn<typeof getMyFinancialProfileClient>(),
}))

const memberProfile = { currency: 'usd', credit_score_range: '670-739' } as FinancialProfile

function useProfileForm(isEdit: boolean) {
  const [structuredData, setStructuredData] = useState<StructuredDataState>({
    topic_ids: ['card-topic'],
    credit_score_range: '740-799',
  })
  const [saveToProfile, setSaveToProfile] = useState(true)
  const profileState = useExperienceProfileState({
    currentUserId: 'author',
    initialSubjectId: isEdit ? 'member-individual' : undefined,
    isEdit,
    initialLoadFailed: isEdit,
    experienceTemplateKey: 'credit_card',
    setStructuredData,
    setSaveToProfile,
  })
  return { ...profileState, structuredData, saveToProfile }
}

describe('experience subject prefill', () => {
  beforeEach(() => {
    vi.mocked(getMyFinancialProfileClient)
      .mockReset()
      .mockResolvedValue({ financial_profile: memberProfile })
  })

  it('replaces the author’s prefill and clears opt-in when a member is selected', async () => {
    const { result } = renderHook(() => useProfileForm(false))
    act(() => result.current.handleSubjectChange('member-individual'))

    await waitFor(() => expect(result.current.structuredData.credit_score_range).toBe('670-739'))
    expect(getMyFinancialProfileClient).toHaveBeenCalledWith('member-individual')
    expect(result.current.subjectIndividualId).toBe('member-individual')
    expect(result.current.structuredData.topic_ids).toEqual(['card-topic'])
    expect(result.current.saveToProfile).toBe(false)
  })

  it('retries the saved member’s profile without replacing the reported credit score', async () => {
    const { result } = renderHook(() => useProfileForm(true))
    act(() => result.current.handleRetry())

    await waitFor(() => expect(result.current.profile).toBe(memberProfile))
    expect(getMyFinancialProfileClient).toHaveBeenCalledWith('member-individual')
    expect(result.current.structuredData.credit_score_range).toBe('740-799')
    expect(result.current.subjectIndividualId).toBeUndefined()
  })

  it('allows the selected member’s profile to be retried after a failed request', async () => {
    vi.mocked(getMyFinancialProfileClient).mockRejectedValueOnce(new Error('Profile unavailable'))
    const { result } = renderHook(() => useProfileForm(false))

    act(() => result.current.handleSubjectChange('member-individual'))
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.profile).toBeNull()

    act(() => result.current.handleRetry())
    await waitFor(() => expect(result.current.profile).toBe(memberProfile))
    expect(result.current.error).toBe(false)
    expect(getMyFinancialProfileClient).toHaveBeenLastCalledWith('member-individual')
  })
})
