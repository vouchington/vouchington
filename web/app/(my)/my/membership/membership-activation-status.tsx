'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ApiError, getApiErrorMessage } from '@vouchington/api-client'
import { MembershipStatus } from '@/components/memberships/membership-status'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { fetchMembership } from '@/lib/api/client/memberships'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { EffectiveMembership, MembershipProviderManagement } from '@/types/api-responses'
import { isEntitledMembership } from './is-entitled-membership'

interface ActivatedMembershipState {
  membership: EffectiveMembership
  management: MembershipProviderManagement | null
}

export function MembershipActivationStatus() {
  const t = useTranslations()
  const router = useRouter()
  const request = useRef<AbortController | null>(null)
  const [activated, setActivated] = useState<ActivatedMembershipState | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => () => request.current?.abort(), [])

  async function checkActivation() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setChecking(true)
    setError(null)
    try {
      const result = await fetchMembership({ signal: controller.signal })
      if (controller.signal.aborted || !isEntitledMembership(result.membership)) return
      setActivated({ membership: result.membership, management: result.management })
      router.replace('/my/membership')
    } catch (err) {
      if (controller.signal.aborted) return
      if (err instanceof ApiError && err.status === 401) {
        router.replace('/login')
        return
      }
      onError(err, { fallback: t('settings.membership.activation.errorDescription') })
      setError(err)
    } finally {
      request.current = null
      if (!controller.signal.aborted) setChecking(false)
    }
  }

  if (activated !== null) {
    return (
      <MembershipStatus
        membership={activated.membership}
        management={activated.management}
      />
    )
  }

  return (
    <Card
      className='space-y-3 p-4'
      aria-live='polite'
    >
      <div role={error !== null ? 'alert' : undefined}>
        <h2 className='text-lg font-semibold'>
          {error !== null
            ? t('settings.membership.activation.errorTitle')
            : t('settings.membership.activation.title')}
        </h2>
        <p className='text-sm text-muted-foreground'>
          {error !== null
            ? getApiErrorMessage(error, t('settings.membership.activation.errorDescription'))
            : t('settings.membership.activation.delayedDescription')}
        </p>
      </div>
      <Button
        type='button'
        variant='outline'
        disabled={checking}
        onClick={checkActivation}
      >
        {t('settings.membership.activation.checkAgain')}
      </Button>
    </Card>
  )
}
