'use client'

import { useSyncExternalStore } from 'react'
import { useOptionalAuth } from '@/lib/auth/context'
import type { ReportableEntityType } from '@/lib/api/client/reports'

const REPORT_SUBMITTED_EVENT = 'voucha:report-submitted'

function getReportStorageKey(
  viewerId: string,
  entityType: ReportableEntityType,
  entityId: string,
  proof: boolean,
) {
  const key = `report:${viewerId}:${entityType}:${entityId}`
  return proof ? `${key}:proof` : key
}

function getReportSubmittedKey(event: Event): string | null {
  if (!(event instanceof CustomEvent)) return null
  const detail = event.detail as unknown
  if (typeof detail !== 'object' || detail === null || !('key' in detail)) return null
  return typeof detail.key === 'string' ? detail.key : null
}

export function markReportSubmitted(
  viewerId: string,
  entityType: ReportableEntityType,
  entityId: string,
  proof: boolean,
) {
  const key = getReportStorageKey(viewerId, entityType, entityId, proof)
  try {
    sessionStorage.setItem(key, 'submitted')
  } catch {
    // Storage may be unavailable in a private browsing session.
  }
  window.dispatchEvent(new CustomEvent(REPORT_SUBMITTED_EVENT, { detail: { key } }))
}

function useReportSubmitted(key: string) {
  return useSyncExternalStore(
    onStoreChange => {
      const onReportSubmitted = (event: Event) => {
        if (getReportSubmittedKey(event) === key) onStoreChange()
      }
      window.addEventListener(REPORT_SUBMITTED_EVENT, onReportSubmitted)
      return () => window.removeEventListener(REPORT_SUBMITTED_EVENT, onReportSubmitted)
    },
    () => {
      try {
        return sessionStorage.getItem(key) === 'submitted'
      } catch {
        return false
      }
    },
    () => false,
  )
}

export function useAvailableReportReasons(entityType: ReportableEntityType, entityId: string) {
  const user = useOptionalAuth()?.currentUser
  const viewerId = user?.id ?? 'guest'
  const ordinarySubmitted = useReportSubmitted(
    getReportStorageKey(viewerId, entityType, entityId, false),
  )
  const proofSubmitted = useReportSubmitted(
    getReportStorageKey(viewerId, entityType, entityId, true),
  )
  return {
    viewerId,
    canReportOrdinary: !ordinarySubmitted,
    canFlagForProof: entityType === 'post' && user?.canFlagPostForProof === true && !proofSubmitted,
  }
}
