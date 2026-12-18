'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ApiError, getApiErrorMessage } from '@vouchington/api-client'
import { MembershipStatus } from '@/components/memberships/membership-status'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { fetchMembership } from '@/lib/api/client/memberships'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { EffectiveMembership, MembershipProviderManagement } from '@/types/api-responses'
import { isEntitledMembership } from './is-entitled-membership'

const ACTIVATION_POLL_INTERVAL_MS = 2_000
const MAX_ACTIVATION_ATTEMPTS = 10

function scheduleNextActivationPoll(callback: () => void): ReturnType<typeof setTimeout> {
  // timer-allow: Track pending membership activation after checkout.
  return setTimeout(callback, ACTIVATION_POLL_INTERVAL_MS)
}

interface ActivatedMembershipState {
  membership: EffectiveMembership
  management: MembershipProviderManagement | null
}

export function MembershipActivationStatus() {
  const t = useTranslations()
  const router = useRouter()
  const routerRef = useRef(router)
  useEffect(() => {
    routerRef.current = router
  }, [router])
  const [activated, setActivated] = useState<ActivatedMembershipState | null>(null)
  const [phase, setPhase] = useState<'activating' | 'delayed' | 'error'>('activating')
  const [pollError, setPollError] = useState<unknown>(null)
  const [cycle, setCycle] = useState(0)

  useEffect(() => {
    if (activated !== null || phase !== 'activating') return undefined

    let cancelled = false
    let attempts = 0
    let lastError: unknown = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined

    const poll = async (): Promise<void> => {
      if (cancelled) return
      attempts += 1
      const requestController = new AbortController()
      controller = requestController

      try {
        const result = await fetchMembership({ signal: requestController.signal })
        if (cancelled) return
        lastError = null
        if (isEntitledMembership(result.membership)) {
          setActivated({
            membership: result.membership,
            management: result.management,
          })
          routerRef.current.replace('/my/membership')
          return
        }
      } catch (err) {
        if (cancelled || (err instanceof Error && err.name === 'AbortError')) return
        if (err instanceof ApiError && err.status === 401) {
          routerRef.current.replace('/login')
          return
        }
        // Retry transient polling failures while awaiting webhook activation; surface the error if retries exhaust.
        lastError = err
      }

      if (cancelled) return
      if (attempts >= MAX_ACTIVATION_ATTEMPTS) {
        if (lastError !== null) {
          setPollError(lastError)
          setPhase('error')
          return
        }
        setPhase('delayed')
        return
      }
      timer = scheduleNextActivationPoll(() => {
        timer = undefined
        void poll()
      })
    }

    if (cycle === 0) {
      timer = scheduleNextActivationPoll(() => {
        timer = undefined
        void poll()
      })
    } else {
      void poll()
    }

    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
      controller?.abort()
    }
  }, [activated, cycle, phase])

  if (activated !== null) {
    return (
      <MembershipStatus
        membership={activated.membership}
        management={activated.management}
      />
    )
  }

  if (phase === 'error') {
    return (
      <Card
        className='space-y-3 p-4'
        role='alert'
      >
        <h2 className='text-lg font-semibold'>{t('settings.membership.activation.errorTitle')}</h2>
        <p className='text-sm text-muted-foreground'>
          {getApiErrorMessage(pollError, t('settings.membership.activation.errorDescription'))}
        </p>
        <div>
          <Button
            type='button'
            variant='outline'
            onClick={() => {
              setPollError(null)
              setPhase('activating')
              setCycle(previous => previous + 1)
            }}
          >
            {t('settings.membership.activation.checkAgain')}
          </Button>
        </div>
      </Card>
    )
  }

  if (phase === 'delayed') {
    return (
      <Card
        className='space-y-3 p-4'
        aria-live='polite'
      >
        <h2 className='text-lg font-semibold'>
          {t('settings.membership.activation.delayedTitle')}
        </h2>
        <p className='text-sm text-muted-foreground'>
          {t('settings.membership.activation.delayedDescription')}
        </p>
        <div>
          <Button
            type='button'
            variant='outline'
            onClick={() => {
              setPhase('activating')
              setCycle(previous => previous + 1)
            }}
          >
            {t('settings.membership.activation.checkAgain')}
          </Button>
        </div>
      </Card>
    )
  }

  return (
    <Card
      className='space-y-3 p-4'
      aria-live='polite'
    >
      <div className='flex items-center gap-2'>
        <Spinner aria-hidden='true' />
        <h2 className='text-lg font-semibold'>{t('settings.membership.activation.title')}</h2>
      </div>
      <p className='text-sm text-muted-foreground'>
        {t('settings.membership.activation.description')}
      </p>
    </Card>
  )
}
