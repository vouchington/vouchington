'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { setHouseholdFinancialAccess } from '@/lib/api/client/households'
import onError, { onSuccess } from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  householdId: string
  /** True on the owner's view of a member; false on the member's view of their own row. */
  isOwner: boolean
  granted: boolean
}

export function HouseholdFinancialAccess({ householdId, isOwner, granted: initialGranted }: Props) {
  const t = useTranslations()
  const [granted, setGranted] = useState(initialGranted)
  const [pending, setPending] = useState(false)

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

  async function change(next: boolean) {
    setPending(true)
    try {
      await setHouseholdFinancialAccess(householdId, next)
      setGranted(next)
      onSuccess(
        next
          ? t('settings.householdFinancialAccess.allowedToast')
          : t('settings.householdFinancialAccess.removedToast'),
      )
    } catch (err) {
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
        {granted
          ? t('settings.householdFinancialAccess.youAllowed')
          : t('settings.householdFinancialAccess.youNotAllowed')}
      </p>
      <Button
        size='sm'
        variant='outline'
        loading={pending}
        disabled={pending}
        onClick={() => {
          void change(!granted)
        }}
        data-pw='household-financial-access-toggle'
      >
        {granted
          ? t('settings.householdFinancialAccess.remove')
          : t('settings.householdFinancialAccess.allow')}
      </Button>
    </div>
  )
}
