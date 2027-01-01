'use client'

import { mayHaveCommitted } from '@/lib/api/write-outcome'
import { useState } from 'react'
import { ApiError } from '@vouchington/api-client'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { Button } from '@/components/ui/button'
import { setHouseholdFinancialAccess } from '@/lib/api/client/households'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  householdId: string
  /** True on the owner's view of a member; false on the member's view of their own row. */
  isOwner: boolean
  granted: boolean | null
  /** Consent is to the owner, so the page shows it in every household shared with them. */
  onChange: (granted: boolean | null) => void
}

export function HouseholdFinancialAccess({ householdId, isOwner, granted, onChange }: Props) {
  const t = useTranslations()
  const [pending, setPending] = useState(false)
  const [membershipGone, setMembershipGone] = useState(false)

  if (isOwner) {
    return (
      <p
        className='text-sm text-muted-foreground'
        data-pw='household-member-financial-access-status'
      >
        {granted
          ? t('settings.householdFinancialAccess.memberAllowed')
          : t('settings.householdFinancialAccess.memberNotAllowed')}
      </p>
    )
  }

  if (membershipGone) {
    return (
      <p
        ref={focusIfLost}
        tabIndex={-1}
        className='text-sm text-muted-foreground'
      >
        {t('settings.householdFinancialAccess.membershipGone')}
      </p>
    )
  }

  async function change(next: boolean) {
    setPending(true)
    try {
      await setHouseholdFinancialAccess(householdId, next)
      onChange(next)
      onSuccess(
        next
          ? t('settings.householdFinancialAccess.allowedToast')
          : t('settings.householdFinancialAccess.removedToast'),
      )
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setMembershipGone(true)
        onError(err, {
          display: 'inline',
          fallback: t('settings.householdFinancialAccess.membershipGone'),
          useServerMessage: false,
        })
        return
      }
      if (mayHaveCommitted(err)) onChange(null)
      onError(err, { fallback: t('settings.householdFinancialAccess.updateFailed') })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className='space-y-2'>
      <p
        className='text-sm text-muted-foreground'
        data-pw='household-financial-access-status'
      >
        {granted === null
          ? t('settings.householdFinancialAccess.updateFailed')
          : granted
            ? t('settings.householdFinancialAccess.youAllowed')
            : t('settings.householdFinancialAccess.youNotAllowed')}
      </p>
      <Button
        size='sm'
        variant='outline'
        loading={pending}
        disabled={pending}
        onClick={() => {
          void change(granted === false)
        }}
        data-pw='household-financial-access-toggle'
      >
        {granted !== false
          ? t('settings.householdFinancialAccess.remove')
          : t('settings.householdFinancialAccess.allow')}
      </Button>
    </div>
  )
}
