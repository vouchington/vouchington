import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import {
  prepareDataForVertical,
  type ExperienceTemplateKey,
  type StructuredDataState,
} from '../experience-fields-state'
import { getMyFinancialProfileClient } from '@/lib/api/client/financial-profile'
import type { FinancialProfile } from '@/types/my'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { isAwaitingFinancialAccess } from '../financial-access'
import type { MyExperienceSubjectsResponseBody } from '@/types/api-responses'

export function useExperienceProfileState({
  initialProfile,
  initialLoadFailed,
  currentUserId,
  initialSubjectId,
  isEdit,
  experienceTemplateKey,
  structuredData,
  setStructuredData,
  setSaveToProfile,
  onSubjectChange,
  subjectOptions = [],
}: {
  subjectOptions?: MyExperienceSubjectsResponseBody['results']
  initialProfile?: FinancialProfile | null
  initialLoadFailed: boolean
  currentUserId?: string
  initialSubjectId?: string
  isEdit: boolean
  experienceTemplateKey: ExperienceTemplateKey | null
  structuredData?: StructuredDataState
  setStructuredData: Dispatch<SetStateAction<StructuredDataState>>
  setSaveToProfile: (save: boolean) => void
  onSubjectChange?: () => void
}) {
  const t = useTranslations()
  const [selectedSubjectId, setSelectedSubjectId] = useState(
    initialSubjectId ?? currentUserId ?? '',
  )
  const [profile, setProfile] = useState(initialProfile ?? null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(initialLoadFailed)
  const [approvedCardTopicId, setApprovedCardTopicId] = useState<string>()
  const requestIdRef = useRef(0)

  const loadProfile = async (individualId: string) => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError(false)
    try {
      const response = await getMyFinancialProfileClient(
        individualId === currentUserId ? undefined : individualId,
      )
      if (requestId !== requestIdRef.current) return
      setProfile(response.financial_profile)
      if (
        !isEdit &&
        (experienceTemplateKey === 'credit_card' || experienceTemplateKey === 'bank_account')
      ) {
        const loadedProfile = response.financial_profile
        setStructuredData(previous =>
          prepareDataForVertical(experienceTemplateKey, previous, loadedProfile),
        )
      }
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      onError(err, { fallback: t('shared.experienceTemplate.form.profileLoadFailed') })
      setError(true)
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }

  const handleSubjectChange = (individualId: string) => {
    if (isEdit || !currentUserId || individualId === selectedSubjectId) return
    onSubjectChange?.()
    setSelectedSubjectId(individualId)
    setProfile(null)
    setSaveToProfile(false)
    setApprovedCardTopicId(undefined)
    setStructuredData(previous => clearExperienceValuesForSubject(previous))
    if (isAwaitingFinancialAccess(subjectOptions, individualId)) {
      // The API refuses the read; drop any request still in flight for the previous subject.
      requestIdRef.current++
      setLoading(false)
      setError(false)
      return
    }
    void loadProfile(individualId)
  }

  const handleRetry = () => {
    if (selectedSubjectId) void loadProfile(selectedSubjectId)
  }

  const primaryTopicId = Array.isArray(structuredData?.topic_ids)
    ? (structuredData.topic_ids[0] as unknown)
    : undefined
  const showApprovedCardOptIn =
    !isEdit &&
    experienceTemplateKey === 'credit_card' &&
    structuredData?.attempt === 'apply' &&
    structuredData.result === 'approved' &&
    typeof primaryTopicId === 'string'
  const isSelf = selectedSubjectId === currentUserId
  const approvalLabel =
    structuredData?.primary_topic_type === 'rewards_program_status'
      ? isSelf
        ? t('shared.experienceTemplate.form.addApprovedRewardsStatus')
        : t('shared.experienceTemplate.form.addSubjectApprovedRewardsStatus')
      : isSelf
        ? t('shared.experienceTemplate.form.addApprovedCard')
        : t('shared.experienceTemplate.form.addSubjectApprovedCard')

  const awaitingAccess = isAwaitingFinancialAccess(subjectOptions, selectedSubjectId)
  return {
    selectedSubjectId,
    awaitingAccess,
    subjectIndividualId:
      !isEdit && selectedSubjectId !== currentUserId ? selectedSubjectId || undefined : undefined,
    profile,
    loading,
    error: error && !awaitingAccess,
    handleSubjectChange,
    handleRetry,
    approvedCardOptIn: showApprovedCardOptIn
      ? {
          checked: approvedCardTopicId === primaryTopicId,
          label: approvalLabel,
          setChecked: (checked: boolean) =>
            setApprovedCardTopicId(checked ? primaryTopicId : undefined),
        }
      : undefined,
  }
}

function clearExperienceValuesForSubject(data: StructuredDataState): StructuredDataState {
  return Object.fromEntries(
    Object.entries(data).filter(([key]) =>
      [
        'topic_ids',
        'topic_names',
        'topic_name',
        'topic_template_key',
        'primary_topic_type',
        'pending_topic_ids',
      ].includes(key),
    ),
  )
}
