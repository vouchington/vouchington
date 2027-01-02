'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { TurnstileField } from '@/components/shared/turnstile-field'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { createCopyrightAppeal } from '@/lib/api/client/copyright-notices'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { useCopyrightTargetSelection } from './copyright-target-selection'

export function CopyrightAppealForm({
  noticeId,
  targetIds,
}: {
  noticeId: string
  targetIds: string[]
}) {
  const t = useTranslations()
  const turnstile = useTurnstileToken('copyright-notices.appeal')
  const [reason, setReason] = useState('')
  const [selectedTargetIds, setSelectedTargetIds] = useCopyrightTargetSelection(targetIds)
  const [pending, startTransition] = useTransition()
  function submit() {
    if (!reason.trim() || !turnstile.token || pending) return
    startTransition(async () => {
      try {
        const result = await createCopyrightAppeal(noticeId, {
          reason: reason.trim(),
          target_ids: selectedTargetIds,
          cf_turnstile_response: turnstile.token ?? undefined,
        })
        onSuccess(
          result.is_duplicate
            ? t('extracted.actions.thisAppealWasAlreadyReceived_9ac93723')
            : t('extracted.actions.appealReceivedAModeratorWillReview_9e14eec6'),
        )
        setReason('')
      } catch (err) {
        onError(err, {
          fallback: t('extracted.actions.weCouldNotSubmitThisAppeal_7cd1b3d4'),
          displayMessageByCode: {
            copyright_submission_in_progress: t('shared.copyrightSubmissionInProgress'),
          },
          tags: { form: 'copyright-appeal' },
        })
        turnstile.reset()
      }
    })
  }
  return (
    <form
      className='space-y-3'
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <fieldset
        disabled={pending}
        className='min-w-0 space-y-3'
      >
        <div className='space-y-1'>
          <Label htmlFor='copyright-appeal-reason'>
            {t('extracted.actions.whyShouldThisActionBeChanged_50bdf438')}
          </Label>
          <Textarea
            id='copyright-appeal-reason'
            value={reason}
            onChange={event => setReason(event.target.value)}
            required
          />
        </div>
        <TargetScopeSelector
          targetIds={targetIds}
          selectedTargetIds={selectedTargetIds}
          onChange={setSelectedTargetIds}
        />
      </fieldset>
      <UnsavedChangesGuard dirty={reason !== ''} />
      <TurnstileField turnstile={turnstile} />
      <Button
        data-pw='copyright-appeal-form-submit'
        type='submit'
        disabled={pending || !reason.trim() || selectedTargetIds.length === 0 || !turnstile.token}
      >
        {t('extracted.appeals.appealForm.submitAppeal_86efa243')}
      </Button>
    </form>
  )
}

export function TargetScopeSelector({
  targetIds,
  selectedTargetIds,
  onChange,
}: {
  targetIds: string[]
  selectedTargetIds: string[]
  onChange: (targetIds: string[]) => void
}) {
  const t = useTranslations()
  function toggle(targetId: string, checked: boolean) {
    onChange(
      checked
        ? [...selectedTargetIds, targetId]
        : selectedTargetIds.filter(selectedTargetId => selectedTargetId !== targetId),
    )
  }
  return (
    <fieldset className='space-y-2 rounded border p-4'>
      <legend className='-mx-1 px-1 text-sm font-medium'>
        {t('extracted.actions.affectedMaterial_601b8bc0')}
      </legend>
      <p className='text-sm text-muted-foreground'>
        {t('extracted.actions.selectAtLeastOneAffectedItem_8882dcb0')}
      </p>
      {targetIds.map((targetId, index) => {
        const id = `copyright-target-${targetId}`
        return (
          <Label
            className='flex items-center gap-2 text-sm'
            htmlFor={id}
            key={targetId}
          >
            <Checkbox
              id={id}
              checked={selectedTargetIds.includes(targetId)}
              onCheckedChange={checked => toggle(targetId, checked === true)}
            />
            {t('extracted.actions.affectedMaterial_601b8bc0')} {index + 1}
          </Label>
        )
      })}
    </fieldset>
  )
}
