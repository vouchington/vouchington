'use client'

import { useState, type SubmitEvent } from 'react'
import { ApiError } from '@vouchington/api-client'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { closeMembershipRefund } from '@/lib/api/client/memberships'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatMoney } from '@/lib/money'
import type { RefundableChargesResponseBody } from '@/types/api-responses'

export function MembershipRefundResolution({
  operation,
  dirty,
  trackClose,
  onClosed,
}: {
  operation: RefundableChargesResponseBody['operations'][number]
  dirty: boolean
  trackClose: () => () => void
  onClosed: () => Promise<void>
}) {
  const closeHintId = `resolution-${operation.id}-close-hint`
  const t = useTranslations()
  const locale = useUiLocale()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (
      dirty ||
      busy ||
      (reason !== 'refunded_outside_app' &&
        reason !== 'lost_dispute' &&
        reason !== 'paid_by_other_means')
    )
      return
    setBusy(true)
    const finishClose = trackClose()
    setError('')
    try {
      await closeMembershipRefund(operation.id, reason)
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null
      setError(
        code === 'MEMBERSHIP_REFUND_BUSY'
          ? t('shared.membershipRefundBusy')
          : code === 'MEMBERSHIP_REFUND_COMPLETE' || code === 'MEMBERSHIP_REFUND_NOT_FOUND'
            ? t('shared.membershipRefundGone')
            : t('shared.membershipRefundCloseFailed'),
      )
      setBusy(false)
      return
    } finally {
      finishClose()
    }
    await onClosed()
  }
  return (
    <form
      onSubmit={submit}
      className='mb-5'
    >
      <fieldset
        disabled={busy}
        className='grid min-w-0 gap-3 rounded-md border p-4'
      >
        <legend className='wrap-anywhere'>
          {formatMoney(operation.amount, locale)} ·{' '}
          {new Date(operation.requested_at).toLocaleString(locale)}
        </legend>
        <p>
          {operation.stopped
            ? t('shared.membershipRefundStopped')
            : t('shared.membershipRefundOpen')}
        </p>
        {operation.cancellation_pending && (
          <p className='font-medium text-destructive'>{t('shared.membershipRefundDrop')}</p>
        )}
        <Label
          id={`resolution-${operation.id}-label`}
          htmlFor={`resolution-${operation.id}`}
        >
          {t('shared.membershipRefundResolution')}
        </Label>
        <Select
          required
          value={reason}
          onValueChange={setReason}
          disabled={busy}
        >
          <SelectTrigger id={`resolution-${operation.id}`}>
            <SelectValue placeholder={t('shared.membershipRefundChoose')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='refunded_outside_app'>
              {t('shared.membershipRefundOutside')}
            </SelectItem>
            <SelectItem value='lost_dispute'>{t('shared.membershipRefundDispute')}</SelectItem>
            <SelectItem value='paid_by_other_means'>{t('shared.membershipRefundOther')}</SelectItem>
          </SelectContent>
        </Select>
        {error && <p role='alert'>{error}</p>}
        {dirty && (
          <p
            id={closeHintId}
            className='text-sm text-muted-foreground'
          >
            {t('shared.membershipRefundCloseHint')}
          </p>
        )}
        <Button
          type='submit'
          aria-describedby={dirty ? closeHintId : undefined}
          disabled={!reason || busy || dirty}
          variant='destructive'
          className='justify-self-start'
        >
          {t('shared.membershipRefundClose')}
        </Button>
      </fieldset>
    </form>
  )
}
