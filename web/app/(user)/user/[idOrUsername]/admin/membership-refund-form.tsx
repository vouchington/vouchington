'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { EMPTY_REFUND_FORM, useUnsavedRefundText } from './membership-refund-form-unsaved.ts'
import { useId, useRef, useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { MembershipRefundAmount } from './membership-refund-amount.tsx'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useMembershipRefundAttempt } from './membership-refund-attempt.ts'
import { chargeKey } from './membership-refund-charge-key.ts'
import { MembershipRefundChargeList } from './membership-refund-charge-list.tsx'
import { MembershipRefundSubmitButton } from './membership-refund-submit-button.tsx'
import { useMembershipRefundSubmission } from './use-membership-refund-submission.ts'
import type {
  MembershipRefundFormProps,
  MembershipRefundFormState,
} from './membership-refund-form.types.ts'
import { useTranslations } from '@/lib/i18n/use-translations'

export function MembershipRefundForm(props: MembershipRefundFormProps) {
  const { actorUserId, userId, charges } = props
  const t = useTranslations()
  const restored = useMembershipRefundAttempt({ actorUserId, targetUserId: userId }, charges)
  if (restored === 'unreadable') {
    return <p role='alert'>{t('extracted.admin.membershipRefundForm.savedRefundUnreadable')}</p>
  }
  return (
    <MembershipRefundFormStateful
      key={`${actorUserId}:${userId}:${restored?.attempt.requestFingerprint ?? charges.map(chargeKey).toSorted().join(',')}:${restored?.reconciliationRetryAt ?? 'ready'}`}
      {...props}
      restored={restored}
    />
  )
}

function MembershipRefundFormStateful({
  actorUserId,
  userId,
  charges,
  onReload,
  closing = false,
  chargesUnavailable,
  onDirtyChange,
  restored,
}: MembershipRefundFormProps & {
  restored: Exclude<ReturnType<typeof useMembershipRefundAttempt>, 'unreadable'>
}) {
  const t = useTranslations()
  const id = useId()
  const amountRef = useRef<HTMLInputElement>(null)
  const [amountInvalid, setAmountInvalid] = useState(false)
  const refundAttemptRef = useRef(restored?.attempt ?? null)
  const [selectedChargeKey, setSelectedChargeKey] = useState(restored?.selectedChargeKey ?? null)
  const [pendingAttempt, setPendingAttempt] = useState(restored?.attempt ?? null)
  const reconciliationRetryAt = pendingAttempt?.reconciliationRetryAt ?? null
  const [formState, setFormState] = useState<MembershipRefundFormState>(
    restored?.formState ?? EMPTY_REFUND_FORM,
  )
  const dirty = useUnsavedRefundText(formState, restored?.formState, onDirtyChange)
  const selectedCharge =
    charges.find(charge => chargeKey(charge) === selectedChargeKey) ?? charges.at(0)
  const updateForm = (patch: Partial<MembershipRefundFormState>) => {
    if (patch.amountStr !== undefined) setAmountInvalid(false)
    setFormState(state => ({ ...state, ...patch }))
  }
  const { handleSubmit, isBusy } = useMembershipRefundSubmission({
    actorUserId,
    userId,
    selectedCharge,
    formState,
    reconciliationRetryAt,
    attemptRef: refundAttemptRef,
    setPendingAttempt,
    onInvalidAmount: () => {
      setAmountInvalid(true)
      amountRef.current?.focus()
    },
    resetForm: () => {
      setSelectedChargeKey(null)
      setFormState(EMPTY_REFUND_FORM)
    },
    onReload,
  })
  const savedPayment = pendingAttempt?.request
  if (!charges.length && !savedPayment) {
    if (chargesUnavailable) return null
    return (
      <p
        data-pw='membership-refund-empty'
        className='text-sm text-muted-foreground'
      >
        {t('extracted.admin.membershipRefundPanel.noRefundableChargesThisMemberMay_92daf09a')}
      </p>
    )
  }
  const intentLocked = isBusy || !!pendingAttempt
  return (
    <form
      className='flex max-w-2xl flex-col gap-4'
      onSubmit={handleSubmit}
      data-pw='membership-refund-form'
    >
      <MembershipRefundChargeList
        charges={charges}
        selectedCharge={selectedCharge}
        savedPayment={savedPayment}
        onSelect={charge => {
          const nextChargeKey = chargeKey(charge)
          if (selectedCharge && nextChargeKey === chargeKey(selectedCharge)) return
          setSelectedChargeKey(nextChargeKey)
          updateForm({ amountStr: '' })
        }}
        disabled={intentLocked}
      />
      <div className='flex flex-col gap-2'>
        <Label htmlFor={`${id}-reason`}>
          {t('extracted.admin.membershipRefundForm.reason_f81ab834')}
        </Label>
        <Select
          value={formState.reason}
          onValueChange={value => updateForm({ reason: value })}
          disabled={intentLocked}
        >
          <SelectTrigger
            id={`${id}-reason`}
            data-pw='membership-refund-reason-select'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='goodwill'>
              {t('extracted.admin.membershipRefundForm.goodwill_1202ac7e')}
            </SelectItem>
            <SelectItem
              value='requested'
              data-pw='membership-refund-reason-requested'
            >
              {t('extracted.admin.membershipRefundForm.requestedByCustomer_50db9996')}
            </SelectItem>
            <SelectItem value='dispute'>
              {t('extracted.admin.membershipRefundForm.dispute_3a8931a9')}
            </SelectItem>
            <SelectItem value='other'>
              {t('extracted.admin.membershipRefundForm.other_f97e9da0')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <MembershipRefundAmount
        ref={amountRef}
        value={formState.amountStr}
        currency={selectedCharge?.amount.currency}
        disabled={intentLocked || closing}
        amountInvalid={amountInvalid}
        onChange={amountStr => updateForm({ amountStr })}
      />
      <div className='flex items-center gap-2 text-sm'>
        <Checkbox
          id={`${id}-revoke`}
          checked={formState.cancel}
          onCheckedChange={checked => updateForm({ cancel: checked === true })}
          disabled={intentLocked}
          data-pw='membership-refund-revoke-checkbox'
        />
        <Label htmlFor={`${id}-revoke`}>
          {t(
            'extracted.admin.membershipRefundForm.alsoCancelSubscriptionRevokeAccessImmediately_dc843975',
          )}
        </Label>
      </div>
      <div className='flex flex-col gap-2'>
        <Label htmlFor={`${id}-note`}>
          {t('extracted.admin.membershipRefundForm.noteOptional_f9b73e1a')}
        </Label>
        <Textarea
          id={`${id}-note`}
          value={formState.note}
          onChange={e => updateForm({ note: e.target.value })}
          disabled={intentLocked || closing}
          placeholder={t('extracted.admin.membershipRefundForm.internalNoteForAuditLog_8c1a7068')}
          data-pw='membership-refund-note-textarea'
        />
      </div>
      <UnsavedChangesGuard dirty={dirty} />
      <MembershipRefundSubmitButton
        cancel={formState.cancel}
        pendingAttempt={pendingAttempt}
        disabled={isBusy || (!savedPayment && !selectedCharge)}
      />
    </form>
  )
}
