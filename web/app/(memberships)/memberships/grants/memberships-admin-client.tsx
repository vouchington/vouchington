'use client'

import onError from '@/lib/on-error'
import { ApiError } from '@vouchington/api-client'
import { useReducer, useRef } from 'react'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { useResolvedBreadcrumbs } from '@/lib/navigation/use-resolved-breadcrumbs'
import { grantMembership, fetchPlans } from '@/lib/api/client/memberships'
import { useTranslations } from '@/lib/i18n/use-translations'
import { groupStripeMembershipProducts } from '@/lib/memberships/catalog'

import { MembershipGrantForm } from './membership-grant-form'
import {
  initialMembershipGrantState,
  membershipGrantReducer,
  isValidDurationDays,
} from './membership-grant-state'

export default function MembershipsAdminPage() {
  const t = useTranslations()
  const [state, dispatch] = useReducer(membershipGrantReducer, initialMembershipGrantState)
  const latestPlanRef = useRef('') // discard stale fetchPlans responses

  function conflictMessage(data: unknown) {
    const details = data && typeof data === 'object' && 'details' in data ? data.details : null
    if (details && typeof details === 'object' && 'kind' in details) {
      if (details.kind === 'paid_subscription') return t('shared.membershipGrantPaidConflict')
      if (
        details.kind === 'staff_grant' &&
        'grant_id' in details &&
        typeof details.grant_id === 'string'
      )
        return t('shared.membershipGrantStaffConflict', { id: details.grant_id })
    }
    return t('shared.membershipGrantConflict')
  }

  async function handlePlanChange(selectedPlan: string) {
    latestPlanRef.current = selectedPlan
    dispatch({ plan: selectedPlan, skuId: '', skuOptions: [], errorMessage: '' })
    if (!selectedPlan) return
    try {
      const r = await fetchPlans()
      if (latestPlanRef.current === selectedPlan) {
        dispatch({ skuOptions: groupStripeMembershipProducts(r.products)[selectedPlan] ?? [] })
      }
    } catch {
      if (latestPlanRef.current === selectedPlan) {
        dispatch({
          errorMessage: t(
            'extracted.grants.membershipsAdminClient.failedToLoadSkusForSelectedPlan_7a1b2c3d',
          ),
        })
      }
    }
  }

  async function handleGrant() {
    if (!state.userId || !state.plan || !state.skuId || !isValidDurationDays(state.durationDays))
      return
    dispatch({ loading: true, successMessage: '', errorMessage: '' })
    try {
      await grantMembership(state.userId, state.plan, state.skuId, Number(state.durationDays))
      dispatch(s => ({
        successMessage: t(
          'extracted.grants.membershipsAdminClient.membershipGrantedSuccessfully_8e9f0a1b',
        ),
        userId: '',
        plan: '',
        skuId: '',
        durationDays: '',
        skuOptions: [],
        userKey: s.userKey + 1,
      }))
    } catch (err) {
      dispatch({
        errorMessage:
          err instanceof ApiError && err.code === 'MEMBERSHIP_GRANT_CONFLICT'
            ? conflictMessage(err.data)
            : onError(err, {
                display: 'inline',
                fallback: t('extracted.grants.membershipsAdminClient.unknownError_2c3d4e5f'),
              }),
      })
    } finally {
      dispatch({ loading: false })
    }
  }

  const breadcrumbItems = useResolvedBreadcrumbs({
    tail: [{ name: 'Memberships', path: '/memberships/grants' }],
  })

  return (
    <div className='space-y-4'>
      <Breadcrumbs items={breadcrumbItems} />
      <div>
        <h1
          data-pw='memberships-admin-heading'
          className='text-2xl font-bold'
        >
          {t('extracted.grants.membershipsAdminClient.membershipsAdmin_1e190901')}
        </h1>
        <p className='text-sm text-muted-foreground'>
          {t('extracted.grants.membershipsAdminClient.grantMembershipsToUsers_016a2232')}
        </p>
      </div>

      <MembershipGrantForm
        state={state}
        dispatch={dispatch}
        handlePlanChange={handlePlanChange}
        handleGrant={handleGrant}
      />
    </div>
  )
}
