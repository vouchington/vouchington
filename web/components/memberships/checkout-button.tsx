/* oxlint-disable no-mistakes/playwright-literals -- Checkout button ID interpolates the plan slug; one substitution is the ast-grep limit, so it cannot be a single literal. */
'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { createMembershipPurchaseIntent } from '@/lib/api/client'

interface CheckoutButtonProps {
  planSlug: string
  productId: string
  planName: string
  onCheckoutPending?: (pending: boolean) => void
  onCheckout?: (checkoutUrl: string) => void
}

export function CheckoutButton({
  planSlug,
  productId,
  planName,
  onCheckout,
  onCheckoutPending,
}: CheckoutButtonProps) {
  const t = useTranslations()
  const redirecting = useRef(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onRestore = useEffectEvent(() => {
    if (!redirecting.current) return
    redirecting.current = false
    setLoading(false)
    onCheckoutPending?.(false)
  })

  useEffect(() => {
    if (!loading) return
    function restore(event: PageTransitionEvent) {
      if (event.persisted) onRestore()
    }
    window.addEventListener('pageshow', restore)
    return () => window.removeEventListener('pageshow', restore)
  }, [loading])

  async function startCheckout() {
    setLoading(true)
    onCheckoutPending?.(true)
    setError(null)
    try {
      const { purchase_intent } = await createMembershipPurchaseIntent(
        'stripe',
        productId,
        crypto.randomUUID(),
      )
      if (purchase_intent.launch.kind !== 'stripe_checkout') {
        setError(t('extracted.actions.checkoutFailed_bc505ce8'))
        return
      }
      const checkoutUrl = purchase_intent.launch.checkout_url
      if (new URL(checkoutUrl).protocol !== 'https:') {
        setError(t('extracted.actions.checkoutRedirectInsecure_88a496ad'))
        return
      }
      if (onCheckout) {
        onCheckout(checkoutUrl)
        return
      }
      window.location.assign(checkoutUrl)
      redirecting.current = true
    } catch (err) {
      setError(
        onError(err, { display: 'inline', fallback: t('shared.requestError.operationFailed') }),
      )
    } finally {
      if (!redirecting.current) {
        setLoading(false)
        onCheckoutPending?.(false)
      }
    }
  }

  return (
    <div>
      <Button
        className='w-full'
        loading={loading}
        disabled={loading}
        onClick={startCheckout}
        data-pw={`subscribe-to-${planSlug}-button`}
      >
        {loading
          ? t('extracted.feed.manageCategoriesMenuItem.loading_47d2a515')
          : t('shared.checkout.subscribeTo', { plan: planName })}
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
