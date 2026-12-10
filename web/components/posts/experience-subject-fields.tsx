'use client'

import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { MyExperienceSubjectsResponseBody, PostResponseBody } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'

type Props = {
  currentUserId?: string
  currentUserName?: string
  subjectOptions: MyExperienceSubjectsResponseBody['subjects']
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
  const activeSubjectId = profileSubject?.individual_id ?? selectedSubjectId ?? currentUserId ?? ''
  const showSubjectSelect =
    canManageProfile && !profileSubject && Boolean(currentUserId) && subjectOptions.length > 0

  return (
    <>
      {showSubjectSelect && (
        <div className='space-y-1'>
          <label
            htmlFor='experience-subject'
            className='text-sm font-medium'
          >
            {t('shared.experienceTemplate.form.subject')}
          </label>
          <Select
            value={activeSubjectId}
            onValueChange={onSubjectChange}
            disabled={disabled || profileLoading}
          >
            <SelectTrigger
              id='experience-subject'
              aria-label='Experience subject'
              data-pw='experience-subject-select'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={currentUserId ?? ''}>
                {currentUserName ?? t('shared.experienceTemplate.form.self')}
              </SelectItem>
              {subjectOptions.map(subject => (
                <SelectItem
                  key={subject.individual_id}
                  value={subject.individual_id}
                >
                  {subject.name ?? t('shared.experienceTemplate.form.householdMember')}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {profileSubject && (
        <p className='text-sm text-muted-foreground'>
          {t('shared.experienceTemplate.form.subject')}:{' '}
          {profileSubject.name ??
            (profileSubject.is_self
              ? (currentUserName ?? t('shared.experienceTemplate.form.self'))
              : t('shared.experienceTemplate.form.householdMember'))}
        </p>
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
