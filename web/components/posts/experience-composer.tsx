'use client'

import type { Dispatch, SetStateAction } from 'react'
import {
  EXPERIENCE_TEMPLATE_LABELS,
  type BuiltInExperienceTemplateKey,
} from '@ts-shared/experiences'
import type { CurrencyCode } from '@ts-shared/money'
import type { FinancialProfile } from '@/types/my'
import type { MyExperienceSubjectsResponseBody, PostResponseBody } from '@/types/api-responses'
import type { Post } from '@/types/posts'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { ExperienceReportFormatSelect } from './experience-report-format'
import { useExperienceReportFormat } from './use-experience-report-format'
import { ExperienceTopicFields } from './experience-topic-fields'
import {
  changeStructuredDataCurrency,
  toTemplateValues,
  type StructuredDataState,
} from './experience-fields-state'
import { ExperienceSubjectFields } from './experience-subject-fields'
import { ExperienceTemplateFields } from './experience-template-fields'
import type { ExperienceFieldErrors } from './experience-validation'

export type ApprovedCardOptIn = {
  checked: boolean
  label: string
  setChecked: (checked: boolean) => void
}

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
  subjectOptions?: MyExperienceSubjectsResponseBody['results']
  selectedSubjectId?: string
  profileSubject?: PostResponseBody['experience_subject']
  canManageProfile?: boolean
  canSaveProfile?: boolean
  profileLoading?: boolean
  profileError?: boolean
  onSubjectChange?: (individualId: string) => void
  onRetryProfile?: () => void
}

const emptySubjectOptions: MyExperienceSubjectsResponseBody['results'] = []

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
  const format = useExperienceReportFormat({
    data,
    templateKey,
    profile,
    savedExperience,
    onTemplateChange,
    onChange,
    onSaveToProfileChange,
    clearErrors,
  })
  const value = toTemplateValues(templateKey, data)
  const keepsFinancialProfile = templateKey === 'credit_card' || templateKey === 'bank_account'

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
        onSubjectChange={individualId => {
          if (individualId !== selectedSubjectId) format.clearDrafts()
          onSubjectChange?.(individualId)
        }}
        onRetryProfile={onRetryProfile}
      />
      <ExperienceTopicFields
        data={data}
        onChange={onChange}
        disabled={disabled}
        errors={errors}
        onPrimaryChange={format.handlePrimaryTopicChange}
      />
      {tags.length === 0 && templateKey && (
        <p className='font-medium'>{t(EXPERIENCE_TEMPLATE_LABELS[templateKey])}</p>
      )}
      {tags.length > 0 && (
        <>
          <ExperienceReportFormatSelect
            templateKey={templateKey}
            topicTemplateKey={format.topicTemplateKey}
            retainedTemplateKey={format.retainedTemplateKey}
            disabled={disabled}
            changeReportFormat={format.changeReportFormat}
          />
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
            hideAttempt={format.hideAttempt}
            hideDate={format.hideDate}
            onChange={next => {
              clearErrors()
              onChange({
                topic_name: data.topic_name,
                topic_ids: tags,
                topic_names: topicNames,
                topic_template_key: data.topic_template_key,
                primary_topic_type: data.primary_topic_type,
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
              <Label htmlFor='experience-add-approved-card'>{approvedCardOptIn.label}</Label>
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
