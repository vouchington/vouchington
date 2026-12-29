'use client'

import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fetchRefundableCharges } from '@/lib/api/client/memberships'
import { MembershipRefundResolution } from './membership-refund-resolution.tsx'
import type { RefundableCharge, RefundableChargesResponseBody } from '@/types/api-responses'
import { chargeKey } from './membership-refund-charge-key.ts'
import { MembershipRefundForm } from './membership-refund-form.tsx'
import { useTranslations } from '@/lib/i18n/use-translations'

type ChargesState =
  | { status: 'loading'; userId: string; request: object | null }
  | {
      status: 'loaded'
      userId: string
      request: object
      charges: RefundableCharge[]
      operations: RefundableChargesResponseBody['operations']
    }

type ChargesAction =
  | { type: 'loading'; userId: string; request: object }
  | {
      type: 'loaded'
      userId: string
      request: object
      charges: RefundableCharge[]
      operations: RefundableChargesResponseBody['operations']
    }

function chargesReducer(state: ChargesState, action: ChargesAction): ChargesState {
  if (action.type === 'loading') return { status: 'loading', ...action }
  if (state.userId !== action.userId || state.request !== action.request) return state
  return { status: 'loaded', ...action }
}

interface MembershipRefundPanelProps {
  actorUserId: string
  userId: string
}

export function MembershipRefundPanel({ actorUserId, userId }: MembershipRefundPanelProps) {
  const [dirty, setDirty] = useState(false)
  // Each close reloads the panel. Keep text fields locked until all pending closes finish.
  const [closingCount, setClosingCount] = useState(0)
  const trackClose = useCallback(() => {
    setClosingCount(count => count + 1)
    return () => setClosingCount(count => count - 1)
  }, [])
  const title = useRef<HTMLDivElement>(null)
  const t = useTranslations()
  const [state, dispatch] = useReducer(chargesReducer, {
    status: 'loading',
    userId,
    request: null,
  })

  const loadCharges = useCallback(async () => {
    const request = {}
    dispatch({ type: 'loading', userId, request })
    try {
      const { charges, operations } = await fetchRefundableCharges(userId)
      dispatch({ type: 'loaded', userId, request, charges, operations })
    } catch (err) {
      console.error('Failed to load refundable charges:', err)
      dispatch({ type: 'loaded', userId, request, operations: [], charges: [] })
    }
  }, [userId])

  useEffect(() => {
    void loadCharges()
  }, [loadCharges])

  const currentState = state.userId === userId ? state : { status: 'loading' as const }

  return (
    <Card>
      <CardHeader>
        <CardTitle
          ref={title}
          data-user={userId}
          tabIndex={-1}
          data-pw='membership-refund-title'
        >
          {t('extracted.admin.membershipRefundPanel.membershipRefunds_9b8009ac')}
        </CardTitle>
        <CardDescription>
          {t('extracted.admin.membershipRefundPanel.issueAStripeRefundAgainstA_625df244')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {currentState.status === 'loading' ? (
          <p className='text-sm text-muted-foreground'>
            {t('extracted.admin.membershipRefundPanel.loadingCharges_8c970572')}
          </p>
        ) : (
          <>
            {currentState.operations.map(operation => (
              <MembershipRefundResolution
                key={operation.id}
                operation={operation}
                dirty={dirty}
                trackClose={trackClose}
                onClosed={async () => {
                  if (!title.current || title.current.dataset.user !== userId) return
                  title.current.focus({ preventScroll: true })
                  await loadCharges()
                }}
              />
            ))}
            <MembershipRefundForm
              key={`${actorUserId}:${userId}:${currentState.charges.map(chargeKey).toSorted().join(',')}`}
              actorUserId={actorUserId}
              userId={userId}
              charges={currentState.charges}
              closing={closingCount > 0}
              onDirtyChange={setDirty}
              onReload={() => {
                void loadCharges()
              }}
            />
          </>
        )}
      </CardContent>
    </Card>
  )
}
