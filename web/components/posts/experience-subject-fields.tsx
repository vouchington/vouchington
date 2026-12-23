'use client'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { MyExperienceSubjectsResponseBody, PostResponseBody } from '@/types/api-responses'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { isAwaitingFinancialAccess } from './financial-access'

type Props = {
  currentUserId?: string
  currentUserName?: string
  subjectOptions: MyExperienceSubjectsResponseBody['results']
  selectedSubjectId?: string
  profileSubject?: PostResponseBody['experience_subject']
  canManageProfile: boolean
  profileLoading: boolean
  profileError: boolean
  disabled: boolean
  onSubjectChange?: (individualId: string) => void
  onRetryProfile?: () => void
}

export function ExperienceSubjectFields({
  currentUserId,
  currentUserName,
  subjectOptions,
  selectedSubjectId,
  profileSubject,
  canManageProfile,
  profileLoading,
  profileError,
  disabled,
  onSubjectChange,
  onRetryProfile,
}: Props) {
  const t = useTranslations()
  const locale = useUiLocale()
  const selfLabel = currentUserName ?? t('shared.experienceTemplate.form.self')
  const fallbackLabel = t('shared.experienceTemplate.form.householdMember')
  const activeSubjectId = profileSubject?.individual_id ?? selectedSubjectId ?? currentUserId ?? ''
  const showSubjectSelect =
    canManageProfile && !profileSubject && Boolean(currentUserId) && subjectOptions.length > 0
  const labels = subjectOptions.map(subject => subject.name ?? fallbackLabel)
  const labelCounts = new Map([[selfLabel, 1]])
  for (const label of labels) labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
  const usedLabels = new Set(labelCounts.keys())
  const distinctLabels = labels.map(label => {
    if (labelCounts.get(label) === 1) return label
    let number = 1
    let numberedLabel: string
    do {
      numberedLabel = `${label} (${number.toLocaleString(locale)})`
      number++
    } while (usedLabels.has(numberedLabel))
    usedLabels.add(numberedLabel)
    return numberedLabel
  })

  return (
    <>
      {showSubjectSelect && (
        <div className='space-y-1'>
          <Label htmlFor='experience-subject'>{t('shared.experienceTemplate.form.subject')}</Label>
          <Select
            value={activeSubjectId}
            onValueChange={onSubjectChange}
            disabled={disabled || profileLoading}
          >
            <SelectTrigger
              id='experience-subject'
              aria-label={t('shared.experienceTemplate.form.subject')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={currentUserId ?? ''}>{selfLabel}</SelectItem>
              {subjectOptions.map((subject, index) => (
                <SelectItem
                  key={subject.individual_id}
                  value={subject.individual_id}
                >
                  {distinctLabels[index]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {profileSubject && (
        <p className='text-sm text-muted-foreground'>
          {t('shared.experienceTemplate.form.subject')}:{' '}
          {profileSubject.name ?? (profileSubject.is_self ? selfLabel : fallbackLabel)}
        </p>
      )}
      {canManageProfile && isAwaitingFinancialAccess(subjectOptions, activeSubjectId) && (
        <output
          className='block text-sm text-muted-foreground'
          data-pw='experience-subject-no-financial-access'
        >
          {t('settings.householdFinancialAccess.experienceNotAllowed')}
        </output>
      )}
      {profileLoading && (
        <output className='block text-sm text-muted-foreground'>
          {t('shared.experienceTemplate.form.profileLoading')}
        </output>
      )}
      {profileError && (
        <div
          role='alert'
          className='flex items-center gap-2 text-sm text-destructive'
        >
          <span>{t('shared.experienceTemplate.form.profileLoadFailed')}</span>
          <Button
            type='button'
            variant='link'
            onClick={onRetryProfile}
            disabled={disabled}
          >
            {t('shared.experienceTemplate.form.profileRetry')}
          </Button>
        </div>
      )}
    </>
  )
}
