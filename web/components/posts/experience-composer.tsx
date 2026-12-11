'use client'

import { useRef, type Dispatch, type SetStateAction } from 'react'
import {
  EXPERIENCE_TEMPLATES,
  toBuiltInExperienceTemplateKey,
  type BuiltInExperienceTemplateKey,
} from '@ts-shared/experiences'
import type { CurrencyCode } from '@ts-shared/money'
import type { FinancialProfile } from '@/types/my'
import type { MyExperienceSubjectsResponseBody, PostResponseBody } from '@/types/api-responses'
import type { Post } from '@/types/posts'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { ExperienceTopicFields } from './experience-topic-fields'
import {
  changeStructuredDataCurrency,
  prepareDataForVertical,
  selectExperiencePrimaryTopic,
  toTemplateValues,
  type StructuredDataState,
} from './experience-fields-state'
import { ExperienceSubjectFields } from './experience-subject-fields'
import { ExperienceTemplateFields } from './experience-template-fields'
import type { ExperienceFieldErrors } from './experience-validation'

export type ApprovedCardOptIn = { checked: boolean; setChecked: (checked: boolean) => void }

type Props = {
  approvedCardOptIn?: ApprovedCardOptIn
  templateKey: BuiltInExperienceTemplateKey | null
  onTemplateChange: (key: BuiltInExperienceTemplateKey | null) => void
  data: StructuredDataState
  onChange: Dispatch<SetStateAction<StructuredDataState>>
  profile?: FinancialProfile | null
  savedExperience?: Pick<Post, 'experience_template_key' | 'structured_data'>
  saveToProfile: boolean
  onSaveToProfileChange: (save: boolean) => void
  disabled: boolean
  errors: ExperienceFieldErrors
  clearErrors: () => void
  currentUserId?: string
  currentUserName?: string
  subjectOptions?: MyExperienceSubjectsResponseBody['subjects']
  selectedSubjectId?: string
  profileSubject?: PostResponseBody['experience_subject']
  canManageProfile?: boolean
  canSaveProfile?: boolean
  profileLoading?: boolean
  profileError?: boolean
  onSubjectChange?: (individualId: string) => void
  onRetryProfile?: () => void
}

const emptySubjectOptions: MyExperienceSubjectsResponseBody['subjects'] = []

export function ExperienceComposer({
  approvedCardOptIn,
  templateKey,
  onTemplateChange,
  data,
  onChange,
  profile,
  savedExperience,
  saveToProfile,
  onSaveToProfileChange,
  disabled,
  errors,
  clearErrors,
  currentUserId,
  currentUserName,
  subjectOptions = emptySubjectOptions,
  selectedSubjectId,
  profileSubject,
  canManageProfile = true,
  canSaveProfile = canManageProfile,
  profileLoading = false,
  profileError = false,
  onSubjectChange,
  onRetryProfile,
}: Props) {
  const t = useTranslations()
  const tags = (data.topic_ids ?? []) as string[]
  const topicNames = (data.topic_names ?? {}) as Record<string, string>
  const topicTemplateKey =
    data.topic_template_key === undefined
      ? templateKey
      : toBuiltInExperienceTemplateKey(data.topic_template_key)
  const formatDrafts = useRef(new Map<Props['templateKey'], StructuredDataState>())
  const prefersFreeForm = useRef(savedExperience?.experience_template_key === null)
  const savedData = savedExperience?.structured_data as StructuredDataState | undefined
  const sameSavedTopic =
    tags.length > 0 && (savedData?.topic_ids as string[] | undefined)?.[0] === tags[0]
  const savedTemplateKey = toBuiltInExperienceTemplateKey(savedExperience?.experience_template_key)
  const sameSavedReport = sameSavedTopic && savedTemplateKey === templateKey
  const retainedTemplateKey =
    sameSavedTopic && savedTemplateKey !== topicTemplateKey ? savedTemplateKey : null
  const value = toTemplateValues(templateKey, data)
  const keepsFinancialProfile = templateKey === 'credit_card' || templateKey === 'bank_account'

  function changeReportFormat(nextKey: BuiltInExperienceTemplateKey | null) {
    if (nextKey === templateKey || tags.length === 0) return
    prefersFreeForm.current = nextKey === null
    const defaults =
      nextKey === 'credit_card' || nextKey === 'bank_account'
        ? prepareDataForVertical(nextKey, {}, profile)
        : {}
    const alternate = formatDrafts.current.get(nextKey)
    formatDrafts.current.set(templateKey, data)
    onTemplateChange(nextKey)
    onChange({
      ...(alternate ?? defaults),
      topic_ids: data.topic_ids,
      topic_name: data.topic_name,
      topic_names: data.topic_names,
      topic_template_key: topicTemplateKey,
      application_date: data.application_date,
      occurred_precision: data.occurred_precision,
    })
    onSaveToProfileChange(false)
    clearErrors()
  }
  return (
    <div className='space-y-4'>
      <ExperienceSubjectFields
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        subjectOptions={subjectOptions}
        selectedSubjectId={selectedSubjectId}
        profileSubject={profileSubject}
        canManageProfile={canManageProfile}
        profileLoading={profileLoading}
        profileError={profileError}
        disabled={disabled}
        onSubjectChange={onSubjectChange}
        onRetryProfile={onRetryProfile}
      />
      <ExperienceTopicFields
        data={data}
        onChange={onChange}
        disabled={disabled}
        errors={errors}
        onPrimaryChange={(id, name, topic) => {
          clearErrors()
          formatDrafts.current.clear()
          const selected = selectExperiencePrimaryTopic(
            data,
            templateKey,
            id,
            name,
            topic?.experience_template_key,
            profile,
            prefersFreeForm.current,
          )
          if (id) onTemplateChange(selected.templateKey)
          onChange(selected.data)
        }}
      />
      {tags.length > 0 && (
        <>
          {(topicTemplateKey || retainedTemplateKey) && (
            <div className='space-y-1'>
              <Label htmlFor='experience-report-format'>
                {t('shared.experienceTemplate.form.reportFormat')}
              </Label>
              <NativeSelect
                id='experience-report-format'
                data-pw='experience-report-format'
                value={templateKey ?? ''}
                disabled={disabled}
                onChange={event =>
                  changeReportFormat(toBuiltInExperienceTemplateKey(event.target.value))
                }
              >
                {topicTemplateKey && (
                  <option value={topicTemplateKey}>
                    {t(EXPERIENCE_TEMPLATES[topicTemplateKey].labelKey)}
                  </option>
                )}
                {retainedTemplateKey && (
                  <option value={retainedTemplateKey}>
                    {t(EXPERIENCE_TEMPLATES[retainedTemplateKey].labelKey)}
                  </option>
                )}
                <option value=''>{t('shared.experienceTemplate.form.freeForm')}</option>
              </NativeSelect>
            </div>
          )}
          <ExperienceTemplateFields
            value={value}
            disabled={disabled}
            defaultCurrency={
              (data.currency as CurrencyCode | undefined) ?? profile?.currency ?? 'usd'
            }
            onCurrencyChange={
              keepsFinancialProfile
                ? currency => onChange(previous => changeStructuredDataCurrency(previous, currency))
                : undefined
            }
            outcomeTextMaxLength={140}
            translate={key => t(key)}
            errors={errors}
            hideAttempt={sameSavedReport && savedData?.attempt == null}
            hideDate={sameSavedReport && savedData?.application_date == null}
            onChange={next => {
              clearErrors()
              onChange({
                topic_name: data.topic_name,
                topic_ids: tags,
                topic_names: topicNames,
                topic_template_key: data.topic_template_key,
                currency: data.currency,
                ...next.details,
                ...next.typedFields,
                ...(next.templateKey
                  ? { ...(next.attempt && { attempt: next.attempt }), result: next.outcome }
                  : { outcome_text: next.outcomeText }),
                application_date: next.occurredOn || undefined,
                occurred_precision: next.occurredPrecision,
              })
            }}
          />
          {approvedCardOptIn && canSaveProfile && (
            <div className='flex items-center gap-2'>
              <Checkbox
                id='experience-add-approved-card'
                checked={approvedCardOptIn.checked}
                disabled={disabled || profileLoading}
                onCheckedChange={checked => approvedCardOptIn.setChecked(checked === true)}
              />
              <Label htmlFor='experience-add-approved-card'>
                {selectedSubjectId === currentUserId
                  ? t('shared.experienceTemplate.form.addApprovedCard')
                  : t('shared.experienceTemplate.form.addSubjectApprovedCard')}
              </Label>
            </div>
          )}
          {keepsFinancialProfile && canSaveProfile && (
            <div className='flex items-center gap-2'>
              <Checkbox
                id='experience-save-profile'
                checked={saveToProfile}
                disabled={disabled || profileLoading || profileError}
                onCheckedChange={checked => onSaveToProfileChange(checked === true)}
              />
              <Label htmlFor='experience-save-profile'>
                {profileSubject?.is_self || selectedSubjectId === currentUserId
                  ? t('shared.experienceTemplate.form.saveProfile')
                  : t('shared.experienceTemplate.form.saveSubjectProfile')}
              </Label>
            </div>
          )}
        </>
      )}
    </div>
  )
}
