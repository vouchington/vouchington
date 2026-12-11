import { act, renderHook, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMyFinancialProfileClient } from '@/lib/api/client/financial-profile'
import onError from '@/lib/on-error'
import type { FinancialProfile } from '@/types/my'
import { prepareDataForVertical, type StructuredDataState } from '../../experience-fields-state'
import { useExperienceProfileState } from '../use-experience-profile-state'

vi.mock(import('@/lib/api/client/financial-profile'), () => ({
  getMyFinancialProfileClient: vi.fn<typeof getMyFinancialProfileClient>(),
}))

vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<typeof onError>() }))

const memberProfile = {
  currency: 'cad',
  credit_score_range: '670-739',
  total_credit_limit: { amount: 1_000_000, currency: 'cad' },
} as FinancialProfile

function useProfileForm(isEdit: boolean, draft: StructuredDataState = {}) {
  const [structuredData, setStructuredData] = useState<StructuredDataState>(() =>
    prepareDataForVertical(
      'credit_card',
      {
        topic_ids: ['card-topic'],
        credit_score_range: '740-799',
        ...draft,
      },
      null,
    ),
  )
  const [saveToProfile, setSaveToProfile] = useState(true)
  const profileState = useExperienceProfileState({
    currentUserId: 'author',
    initialSubjectId: isEdit ? 'member-individual' : undefined,
    isEdit,
    initialLoadFailed: true,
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
    expect(result.current.structuredData).not.toHaveProperty('total_credit_limit_all_cards')
    expect(result.current.subjectIndividualId).toBeUndefined()
  })

  it('adopts the profile currency and balances after retrying a failed initial read', async () => {
    const { result } = renderHook(() => useProfileForm(false))

    act(() => result.current.handleRetry())

    await waitFor(() =>
      expect(result.current.structuredData).toMatchObject({
        currency: 'cad',
        total_credit_limit_all_cards: memberProfile.total_credit_limit,
      }),
    )
  })

  it('retains the author’s chosen currency after retrying a failed initial read', async () => {
    const { result } = renderHook(() => useProfileForm(false, { currency: 'usd' }))

    act(() => result.current.handleRetry())

    await waitFor(() => expect(result.current.profile).toBe(memberProfile))
    expect(result.current.structuredData.currency).toBe('usd')
    expect(result.current.structuredData).not.toHaveProperty('total_credit_limit_all_cards')
  })

  it('allows the selected member’s profile to be retried after a failed request', async () => {
    const error = new Error('Profile unavailable')
    vi.mocked(getMyFinancialProfileClient).mockRejectedValueOnce(error)
    const { result } = renderHook(() => useProfileForm(false))

    act(() => result.current.handleSubjectChange('member-individual'))
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(onError).toHaveBeenCalledWith(error, { fallback: expect.any(String) })
    expect(result.current.profile).toBeNull()

    act(() => result.current.handleRetry())
    await waitFor(() => expect(result.current.profile).toBe(memberProfile))
    expect(result.current.error).toBe(false)
    expect(getMyFinancialProfileClient).toHaveBeenLastCalledWith('member-individual')
  })
})
