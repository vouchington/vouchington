'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { createBillingPortalSession } from '@/lib/api/client'

type Props = {
  className?: string
  /** The page the billing portal links back to. */
  returnPath: string
}

export function BillingPortalButton({ className, returnPath }: Props) {
  const t = useTranslations()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function openBillingPortal() {
    setLoading(true)
    setError(null)
    try {
      const { portal_session } = await createBillingPortalSession(returnPath)
      if (!portal_session?.url) {
        setError(t('extracted.actions.billingPortalFailed_cb74c49e'))
        return
      }
      if (new URL(portal_session.url).protocol !== 'https:') {
        setError(t('extracted.actions.billingRedirectInsecure_49f20d11'))
        return
      }
      window.location.assign(portal_session.url)
    } catch (err) {
      setError(
        onError(err, { display: 'inline', fallback: t('shared.requestError.operationFailed') }),
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className='w-full'>
      <Button
        data-pw='billing-portal-button-open-billing-portal'
        variant='outline'
        className={className}
        loading={loading}
        disabled={loading}
        onClick={openBillingPortal}
      >
        {loading
          ? t('extracted.memberships.membershipStatus.loading_47d2a515')
          : t('extracted.memberships.membershipStatus.manageBilling_6d3a16f5')}
      </Button>
      {error && (
        <p
          role='alert'
          className='mt-2 text-sm text-destructive'
        >
          {error}
        </p>
      )}
    </div>
  )
}
