'use client'

import { apiErrorText } from '@/lib/api/display-message'
import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ApiError, getPaginatedQueryKey } from '@vouchington/api-client'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { useQueryScopedRemovals } from '@vouchington/api-client/paginated-list'
import { mergePageResultsById } from '@ts-shared/utils/collections'
import type { PageInfo } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import { isRevokedIntegrityPenalty } from './integrity-reconciliation'
import type { IntegrityPenaltyRecord } from './integrity-penalty-record'

export type { IntegrityPenaltyRecord } from './integrity-penalty-record'

export type IntegrityPenaltyStatus = 'active' | 'revoked' | 'all'

interface IntegrityPenaltyPage<P extends IntegrityPenaltyRecord> {
  results: P[]
  page_info: PageInfo
}

interface IntegrityPenaltyHookOptions<P extends IntegrityPenaltyRecord> {
  endpoint: string
  initialData: IntegrityPenaltyPage<P>
  initialStatus: IntegrityPenaltyStatus
  listPath: string
  paginationParams?: Record<string, string>
  available?: boolean
  getById: (id: string) => Promise<{ penalty: P }>
  revoke: (id: string) => Promise<{ penalty: P }>
  scopeGuard?: (page: IntegrityPenaltyPage<P>) => boolean
}

export function isAmbiguousIntegrityMutationFailure(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status === 408 || error.status >= 500
}

function isNotFoundIntegrityPenalty(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404
}

export function useIntegrityPenalties<P extends IntegrityPenaltyRecord>(
  options: IntegrityPenaltyHookOptions<P>,
) {
  const router = useRouter()
  const t = useTranslations()
  const [isPending, startTransition] = useTransition()
  const [selectedStatus, setSelectedStatus] = useState(options.initialStatus)
  const statusParam = options.initialStatus === 'all' ? undefined : options.initialStatus
  const paginationParams = {
    ...options.paginationParams,
    status: statusParam,
  }
  const paginated = usePaginatedList(options.initialData, options.endpoint, paginationParams)
  const actionLocks = useRef(new Set<string>())
  // ast-grep-ignore: web-row-swap-needs-focus -- IntegrityPenaltyRow keeps the same button for both presses, and IntegrityPenaltiesTable moves the focus when it goes
  const [confirming, setConfirming] = useState<Record<string, boolean>>({})
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({})
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({})
  const [reconciliationRequired, setReconciliationRequired] = useState<Record<string, boolean>>({})
  const [overrides, setOverrides] = useState<Record<string, P>>({})
  // ast-grep-ignore: web-row-removal-needs-focus -- IntegrityPenaltiesTable runs each action through useActionFocus
  const { remove: removePenalty, removedIds } = useQueryScopedRemovals(
    getPaginatedQueryKey(options.endpoint, paginationParams),
  )
  const scopeAvailable =
    options.available !== false &&
    (options.scopeGuard ? paginated.pages.every(page => options.scopeGuard!(page)) : true)

  function handleStatusChange(status: IntegrityPenaltyStatus) {
    setSelectedStatus(status)
    startTransition(() => {
      const query = status === 'active' ? '' : `?status=${status}`
      router.replace(`${options.listPath}${query}`)
    })
  }

  function handleRefresh() {
    startTransition(() => router.refresh())
  }

  function releaseLock(id: string) {
    actionLocks.current.delete(id)
  }

  function completeReconciliation(id: string) {
    setReconciliationRequired(previous => ({ ...previous, [id]: false }))
    setActionErrors(previous => ({ ...previous, [id]: '' }))
    setActionLoading(previous => ({ ...previous, [id]: false }))
    releaseLock(id)
  }

  function applyConfirmedPenalty(penalty: P) {
    if (options.initialStatus === 'active' && isRevokedIntegrityPenalty(penalty)) {
      removePenalty(penalty.id)
      return
    }
    setOverrides(previous => ({ ...previous, [penalty.id]: penalty }))
  }

  async function reconcile(id: string): Promise<boolean> {
    actionLocks.current.add(id)
    setReconciliationRequired(previous => ({ ...previous, [id]: true }))
    setActionLoading(previous => ({ ...previous, [id]: true }))
    try {
      const { penalty } = await options.getById(id)
      applyConfirmedPenalty(penalty)
      completeReconciliation(id)
      return true
    } catch (err) {
      if (isNotFoundIntegrityPenalty(err)) {
        removePenalty(id)
        completeReconciliation(id)
        return true
      }
      setActionErrors(previous => ({
        ...previous,
        [id]: apiErrorText(err, t('extracted.flags.integrityPenalties.reloadFailed_a52df981')),
      }))
      return false
    }
  }

  async function revokeWithConfirmation(id: string) {
    if (!scopeAvailable) return
    if (!confirming[id]) {
      setConfirming(previous => ({ ...previous, [id]: true }))
      return
    }
    if (actionLocks.current.has(id)) return
    actionLocks.current.add(id)
    setActionLoading(previous => ({ ...previous, [id]: true }))
    setConfirming(previous => ({ ...previous, [id]: false }))
    setActionErrors(previous => ({ ...previous, [id]: '' }))
    try {
      const response = await options.revoke(id)
      applyConfirmedPenalty(response.penalty)
      setActionLoading(previous => ({ ...previous, [id]: false }))
      releaseLock(id)
    } catch (err) {
      if (isAmbiguousIntegrityMutationFailure(err) || isNotFoundIntegrityPenalty(err)) {
        setReconciliationRequired(previous => ({ ...previous, [id]: true }))
        setActionErrors(previous => ({
          ...previous,
          [id]: t('extracted.flags.integrityPenalties.resultUncertain_e24ec07b'),
        }))
        await reconcile(id)
      } else {
        setActionErrors(previous => ({
          ...previous,
          [id]: apiErrorText(err, t('extracted.flags.integrityPenalties.revokeFailed_c719e9c2')),
        }))
        setActionLoading(previous => ({ ...previous, [id]: false }))
        releaseLock(id)
      }
    }
  }

  const penalties = scopeAvailable
    ? mergePageResultsById(paginated.pages).reduce<P[]>((visible, penalty) => {
        if (!removedIds.has(penalty.id)) visible.push(overrides[penalty.id] ?? penalty)
        return visible
      }, [])
    : []

  return {
    ...paginated,
    actionErrors,
    actionLoading,
    confirming,
    handleRefresh,
    handleStatusChange,
    isPending,
    penalties,
    reconcile,
    reconciliationRequired,
    removedIds,
    revokeWithConfirmation,
    scopeAvailable,
    selectedStatus,
  }
}

export type IntegrityPenaltiesState<P extends IntegrityPenaltyRecord> = ReturnType<
  typeof useIntegrityPenalties<P>
>
