'use client'

import { useSyncExternalStore } from 'react'
import { createMembershipRefund } from '@/lib/api/client/memberships'
import { chargeKey } from './membership-refund-charge-key.ts'
import {
  isObject,
  isRefundRequest,
  matchesRefundRequest,
} from './membership-refund-attempt-validation.ts'
import type { MembershipRefundFormState } from './membership-refund-form.types.ts'
import type { RefundRequest } from './membership-refund-request.ts'
import type { RefundableCharge } from '@/types/api-responses'
import { majorUnitsInputValue } from '@/lib/money'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'

const STORAGE_KEY_PREFIX = 'voucha:membership-refund-attempt:v2:'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const MAX_AUTOMATIC_REFUND_RETRIES = 3

export type MembershipRefundAttempt = {
  actorUserId: string
  request: RefundRequest
  requestFingerprint: string
  automaticRetries: number
  idempotencyKey: string
  reconciliationRetryAt: number | null
}

export type MembershipRefundAttemptScope = {
  actorUserId: string
  targetUserId: string
}

export function prepareMembershipRefundAttempt(
  scope: MembershipRefundAttemptScope,
  request: RefundRequest,
): MembershipRefundAttempt | null {
  const requestFingerprint = JSON.stringify([scope.actorUserId, request])
  const attempt = {
    actorUserId: scope.actorUserId,
    request,
    requestFingerprint,
    automaticRetries: 0,
    idempotencyKey: crypto.randomUUID(),
    reconciliationRetryAt: null,
  }
  return persistMembershipRefundAttempt(scope, attempt) ? attempt : null
}

export function submitMembershipRefundAttempt(
  attempt: MembershipRefundAttempt,
): ReturnType<typeof createMembershipRefund> {
  return createMembershipRefund({
    ...attempt.request,
    idempotency_key: attempt.idempotencyKey,
  })
}

export function persistPendingRefundAttempt(
  scope: MembershipRefundAttemptScope,
  attempt: MembershipRefundAttempt,
  retryAfterSeconds: number,
): MembershipRefundAttempt {
  const pendingAttempt = {
    ...attempt,
    reconciliationRetryAt: Date.now() + retryAfterSeconds * 1000,
  }
  persistMembershipRefundAttempt(scope, pendingAttempt)
  return pendingAttempt
}

export function persistMembershipRefundAttempt(
  scope: MembershipRefundAttemptScope,
  attempt: MembershipRefundAttempt,
): boolean {
  try {
    sessionStorage.setItem(storageKey(scope), JSON.stringify(attempt))
    return true
  } catch {
    // Only retries may continue in memory. Their original key was already saved.
    return false
  }
}

export function clearMembershipRefundAttempt(scope: MembershipRefundAttemptScope): void {
  const key = storageKey(scope)
  try {
    sessionStorage.removeItem(key)
  } catch {
    try {
      sessionStorage.setItem(key, 'null')
    } catch {
      /* Terminal in-memory cleanup remains authoritative. */
    }
  }
}

export function useMembershipRefundAttempt(
  scope: MembershipRefundAttemptScope,
  charges: RefundableCharge[],
) {
  const uiLocale = useUiLocale()
  const storedValue = useSyncExternalStore(
    subscribeToMembershipRefundAttempt,
    () => readStoredValue(scope),
    getServerSnapshot,
  )
  if (storedValue === undefined) return undefined
  if (storedValue === null || storedValue === 'null') return null
  const attempt = storedValue && parseMembershipRefundAttempt(storedValue, scope)
  if (!attempt) return 'unreadable' as const
  const charge = charges.find(candidate => matchesRefundRequest(candidate, attempt.request))
  return {
    attempt,
    selectedChargeKey: charge ? chargeKey(charge) : null,
    formState: {
      reason: attempt.request.reason,
      cancel: attempt.request.cancel,
      amountStr: attempt.request.amount
        ? majorUnitsInputValue(attempt.request.amount, uiLocale)
        : '',
      note: attempt.request.note ?? '',
    } satisfies MembershipRefundFormState,
  }
}

function readStoredValue(scope: MembershipRefundAttemptScope): string | null | false {
  try {
    return sessionStorage.getItem(storageKey(scope))
  } catch {
    return false
  }
}

function parseMembershipRefundAttempt(
  storedValue: string,
  scope: MembershipRefundAttemptScope,
): MembershipRefundAttempt | null {
  try {
    const value: unknown = JSON.parse(storedValue)
    // Existing v2 refunds must replay with the saved request and idempotency key.
    if (isObject(value) && !Object.hasOwn(value, 'automaticRetries')) value.automaticRetries = 0
    if (!isMembershipRefundAttempt(value, scope)) return null
    // A tab closed before the first reply has no deadline. Retry immediately under the same cap.
    return { ...value, reconciliationRetryAt: value.reconciliationRetryAt ?? 0 }
  } catch {
    return null
  }
}

function isMembershipRefundAttempt(
  value: unknown,
  scope: MembershipRefundAttemptScope,
): value is MembershipRefundAttempt {
  if (!isObject(value) || value.actorUserId !== scope.actorUserId) return false
  if (
    typeof value.automaticRetries !== 'number' ||
    !Number.isInteger(value.automaticRetries) ||
    value.automaticRetries < 0 ||
    value.automaticRetries > MAX_AUTOMATIC_REFUND_RETRIES
  )
    return false
  if (!isRefundRequest(value.request, scope.targetUserId)) return false
  if (value.requestFingerprint !== JSON.stringify([scope.actorUserId, value.request])) return false
  if (typeof value.idempotencyKey !== 'string' || !UUID_PATTERN.test(value.idempotencyKey)) {
    return false
  }
  return (
    value.reconciliationRetryAt === null ||
    (typeof value.reconciliationRetryAt === 'number' &&
      Number.isInteger(value.reconciliationRetryAt) &&
      value.reconciliationRetryAt >= 0)
  )
}

function storageKey(scope: MembershipRefundAttemptScope): string {
  return `${STORAGE_KEY_PREFIX}${scope.actorUserId}:${scope.targetUserId}`
}

function subscribeToMembershipRefundAttempt(): () => void {
  return () => undefined
}

function getServerSnapshot(): undefined {
  return undefined
}
