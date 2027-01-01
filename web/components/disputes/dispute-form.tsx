'use client'

import type { Dismissal } from '@vouchington/react-unsaved-changes'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { TurnstileField } from '@/components/shared/turnstile-field'
import type { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { useTranslations } from '@/lib/i18n/use-translations'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { REVIEW_DISPUTE_REASONS } from '@ts-shared/utils/moderation-catalogs'
import { DISPUTE_REASON_LABEL_KEYS } from './dispute-reasons'

interface DisputeFormProps {
  dismissal?: React.RefObject<Dismissal | null>
  submitted: boolean
  reason: string
  claimText: string
  loading: boolean
  error: string | null
  turnstile: ReturnType<typeof useTurnstileToken>
  onReasonChange: (v: string) => void
  onClaimTextChange: (v: string) => void
  onSubmit: (e: { preventDefault: () => void }) => void
  onClose: () => void
}

export function DisputeForm({
  dismissal,
  submitted,
  reason,
  claimText,
  loading,
  error,
  turnstile,
  onReasonChange,
  onClaimTextChange,
  onSubmit,
  onClose,
}: DisputeFormProps) {
  const t = useTranslations()
  if (submitted) {
    return (
      <div
        className='space-y-3'
        data-pw='dispute-submitted'
      >
        <p
          ref={focusIfLost}
          tabIndex={-1}
          className='text-sm text-green-700 dark:text-green-400'
        >
          {t('extracted.disputes.disputeForm.yourDisputeHasBeenSubmittedAnd_33859595')}{' '}
          <Link
            href='/my/disputes'
            className='underline'
          >
            {t('extracted.disputes.disputeForm.myDisputes_5f61fead')}
          </Link>
          {t('extracted.disputes.disputeForm.text_cdb4ee2a')}
        </p>
        <Button
          data-pw='dispute-form-close'
          onClick={onClose}
        >
          {t('extracted.disputes.disputeForm.close_7d9eb7ac')}
        </Button>
      </div>
    )
  }

  return (
    <form
      onSubmit={onSubmit}
      className='space-y-4'
      data-pw='dispute-form'
    >
      <fieldset
        disabled={loading}
        className='min-w-0 space-y-4'
      >
        <div className='space-y-1'>
          <Label htmlFor='dispute-reason'>
            {t('extracted.disputes.disputeForm.reason_f81ab834')}
          </Label>
          <Select
            value={reason}
            onValueChange={onReasonChange}
            required
          >
            <SelectTrigger
              id='dispute-reason'
              data-pw='dispute-reason-select'
            >
              <SelectValue
                placeholder={t('extracted.disputes.disputeForm.selectAReason_8f60b865')}
              />
            </SelectTrigger>
            <SelectContent>
              {REVIEW_DISPUTE_REASONS.map(value => (
                <SelectItem
                  key={value}
                  value={value}
                >
                  {t(DISPUTE_REASON_LABEL_KEYS[value])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className='space-y-1'>
          <Label htmlFor='claim-text'>
            {t('extracted.disputes.disputeForm.yourClaim_d9122523')}
          </Label>
          <UnsavedChangesGuard
            dismissal={dismissal}
            dirty={!loading && claimText !== ''}
          />
          <Textarea
            id='claim-text'
            value={claimText}
            onChange={e => onClaimTextChange(e.target.value)}
            placeholder={t('extracted.disputes.disputeForm.explainWhyThisReviewShouldBe_880580dc')}
            rows={4}
            maxLength={4000}
            required
            data-pw='claim-text'
          />
          <p className='text-xs text-muted-foreground'>
            {t('extracted.disputes.disputeForm.countMax_8596086d', {
              count: claimText.length,
              max: 4000,
            })}
          </p>
        </div>
      </fieldset>
      <TurnstileField turnstile={turnstile} />
      {error ? (
        <p
          role='alert'
          className='text-sm text-destructive'
        >
          {error}
        </p>
      ) : null}
      <div className='flex gap-2'>
        <Button
          type='submit'
          loading={loading}
          disabled={loading || !reason || !claimText.trim() || !turnstile.token}
          data-pw='dispute-submit'
        >
          {loading
            ? t('extracted.disputes.disputeForm.submitting_64115d5b')
            : t('extracted.disputes.disputeForm.submitDispute_4562c32e')}
        </Button>
        <Button
          data-pw='dispute-form-cancel'
          type='button'
          variant='outline'
          onClick={onClose}
        >
          {t('extracted.disputes.disputeForm.cancel_19766ed6')}
        </Button>
      </div>
    </form>
  )
}
