import { useId, type Ref } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getCurrency, type CurrencyCode } from '@ts-shared/money'

export function MembershipRefundAmount({
  ref,
  value,
  currency,
  disabled,
  amountInvalid,
  onChange,
}: {
  ref: Ref<HTMLInputElement>
  value: string
  currency: CurrencyCode | undefined
  disabled: boolean
  amountInvalid: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  const t = useTranslations()
  return (
    <div className='flex flex-col gap-2'>
      <Label htmlFor={`${id}-amount`}>
        {t('extracted.admin.membershipRefundForm.amountCentsLeaveBlankForFull_209317b3')}
      </Label>
      <Input
        id={`${id}-amount`}
        type='text'
        ref={ref}
        aria-invalid={amountInvalid}
        aria-describedby={amountInvalid ? `${id}-amount-error` : undefined}
        inputMode='decimal'
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={disabled}
        data-pw='membership-refund-amount-input'
        placeholder={t('extracted.admin.membershipRefundForm.forExampleAmount_0286fc9b', {
          amount: currency && getCurrency(currency).minor_unit_exponent === 0 ? '500' : '5.00',
        })}
      />
      {amountInvalid && (
        <p
          id={`${id}-amount-error`}
          role='alert'
          className='text-sm text-destructive'
        >
          {t('extracted.my.spendingCategoriesManager.pleaseEnterAValidAmount_010f1dd6')}
        </p>
      )}
    </div>
  )
}
