'use client'

import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fetchRefundableCharges } from '@/lib/api/client/memberships'
import { MembershipRefundResolution } from './membership-refund-resolution.tsx'
import type { RefundableChargesResponseBody } from '@/types/api-responses'
import { MembershipRefundForm } from './membership-refund-form.tsx'
import { useTranslations } from '@/lib/i18n/use-translations'

type ChargesState = RefundableChargesResponseBody & {
  status: 'loading' | 'reloading' | 'loaded'
  userId: string
  request: object | null
}

type ChargesAction = { userId: string; request: object } & (
  | { type: 'loading'; closedId?: string }
  | { type: 'loaded'; data: RefundableChargesResponseBody }
  | { type: 'failed' }
)

function chargesReducer(state: ChargesState, action: ChargesAction): ChargesState {
  const { userId, request } = action
  if (action.type === 'loading') {
    const operations =
      state.userId === userId
        ? state.operations.filter(operation => operation.id !== action.closedId)
        : []
    const status = state.userId === userId && state.status !== 'loading' ? 'reloading' : 'loading'
    return { status, userId, request, charges: [], operations }
  }
  if (state.userId !== userId || state.request !== request) return state
  if (action.type === 'failed') {
    return { ...state, status: 'loaded', charges_error_code: 'REFUND_CHARGES_UNAVAILABLE' }
  }
  return { ...action.data, status: 'loaded', userId, request }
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
    operations: [],
    charges: [],
  })

  const loadCharges = useCallback(
    async (closedId?: string) => {
      const request = {}
      dispatch({ type: 'loading', userId, request, closedId })
      try {
        const data = await fetchRefundableCharges(userId)
        dispatch({ type: 'loaded', userId, request, data })
      } catch (err) {
        console.error('Failed to load refundable charges:', err)
        dispatch({ type: 'failed', userId, request })
      }
    },
    [userId],
  )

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
        {currentState.status !== 'loaded' ? (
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
                  await loadCharges(operation.id)
                }}
              />
            ))}
            {currentState.charges_error_code === 'REFUND_CHARGES_UNAVAILABLE' && (
              <div>
                <p role='alert'>{t('extracted.admin.membershipRefundPanel.chargesUnavailable')}</p>
                <Button
                  type='button'
                  variant='outline'
                  onClick={() => {
                    title.current?.focus({ preventScroll: true })
                    void loadCharges()
                  }}
                >
                  {t('extracted.admin.membershipRefundPanel.retry')}
                </Button>
              </div>
            )}
          </>
        )}
        {currentState.status !== 'loading' && (
          <MembershipRefundForm
            chargesUnavailable={
              currentState.status === 'reloading' || !!currentState.charges_error_code
            }
            key={`${actorUserId}:${userId}`}
            actorUserId={actorUserId}
            userId={userId}
            charges={currentState.charges}
            closing={closingCount > 0}
            onDirtyChange={setDirty}
            onReload={() => {
              void loadCharges()
            }}
          />
        )}
      </CardContent>
    </Card>
  )
}
