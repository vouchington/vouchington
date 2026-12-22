'use client'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useEffectEvent, useEffect, useRef, useState } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import { enqueuePsqlJob, fetchMigrations, fetchPartitions } from '@/lib/api/client/psql'
import type { MigrationStatusResponse, PartitionStatusResponseBody } from '@/types/api-responses'
import { isPostgreSQLStreamSnapshot } from '../stream-snapshots'
import { useSnapshotStream } from '../use-snapshot-stream'
export type PartitionAction = 'createPartitions' | 'cleanupPartitions'
export type ClassifierPartitionRange = { fromDate: string; toDate: string; maxDefaultRows?: number }
export type RequestPartitionRange = ClassifierPartitionRange
export type PsqlAction =
  | 'runMigrations'
  | 'runViews'
  | 'runConfigDriven'
  | 'createPartitions'
  | 'cleanupPartitions'
export const PARTITION_ACTION_LABELS: Record<PartitionAction, string> = {
  createPartitions: 'Create Partitions',
  cleanupPartitions: 'Cleanup Partitions',
}
export const PARTITION_ACTION_DESCRIPTIONS: Record<PartitionAction, string> = {
  createPartitions: 'This will create future monthly partitions for crawl and RSS history tables.',
  cleanupPartitions:
    'This will drop expired partitions that are past their retention period. Dropped partitions cannot be recovered.',
}
export const PARTITION_ACTION_TOOLTIPS: Record<PartitionAction, string> = {
  createPartitions: 'Creates future monthly crawl and RSS history partitions',
  cleanupPartitions: 'Drops expired partitions that are past their retention period',
}
export function usePostgreSQLAdminState() {
  const t = useTranslations()
  const [partitions, setPartitions] = useState<PartitionStatusResponseBody | null>(null)
  const [status, setStatus] = useState<MigrationStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({})
  const [pendingAction, setPendingAction] = useState<PartitionAction | null>(null)
  const [pendingClassifierRange, setPendingClassifierRange] =
    useState<ClassifierPartitionRange | null>(null)
  const [pendingRequestRange, setPendingRequestRange] = useState<RequestPartitionRange | null>(null)
  const [loadedAt, setLoadedAt] = useState<string | null>(null)
  const revision = useRef(0)
  const loadDataPendingRef = useRef(false)

  const partitionRequest = useRef(0)
  function loadPartitions() {
    const request = ++partitionRequest.current
    return fetchPartitions()
      .then(data => {
        if (request === partitionRequest.current) setPartitions(data)
        return data
      })
      .catch((err: unknown) => {
        if (request !== partitionRequest.current) return
        setPartitions(null)
        onError(err, { fallback: 'Could not load partition sizes' })
      })
  }

  async function loadData(silent = false) {
    if (loadDataPendingRef.current) return
    if (!silent) {
      setLoading(true)
      void loadPartitions()
    }
    await refresh()
  }

  async function refresh() {
    if (loadDataPendingRef.current) return
    loadDataPendingRef.current = true
    const requestRevision = revision.current
    try {
      const nextStatus = await fetchMigrations()
      if (requestRevision === revision.current) {
        setLoadedAt(new Date().toISOString())
        setError(null)
        setStatus(nextStatus)
      }
    } catch (err) {
      if (requestRevision === revision.current) {
        setError(
          onError(err, { display: 'inline', fallback: t('shared.requestError.databaseStatus') }),
        )
      }
    } finally {
      loadDataPendingRef.current = false
      if (requestRevision === revision.current) setLoading(false)
    }
  }

  const disconnected = useSnapshotStream({
    url: '/api/v1/admin/postgresql/stream',
    onSnapshot(event) {
      let parsed: unknown
      const raw: unknown = event.data
      if (typeof raw !== 'string') return
      try {
        parsed = JSON.parse(raw)
      } catch {
        return
      }
      if (!isPostgreSQLStreamSnapshot(parsed)) return
      revision.current++
      if ('error' in parsed) {
        setError(parsed.error)
        setLoading(false)
        return
      }
      setStatus(parsed)
      setLoadedAt(new Date().toISOString())
      setError(null)
      setLoading(false)
    },
  })

  // Load once even when the stream is slow or unavailable.
  const initialRefresh = useEffectEvent(refresh)
  useEffect(() => {
    void loadPartitions()
    void initialRefresh()
  }, [])

  async function handleAction(
    type: PsqlAction,
    ranges?: {
      firstSplit?: 'classifier' | 'user-data-request'
      classifierRange?: ClassifierPartitionRange
      requestRange?: RequestPartitionRange
    },
  ) {
    setActionLoading(prev => ({ ...prev, [type]: true }))
    try {
      await enqueuePsqlJob(type, ranges)
      onSuccess(`${type} job queued`)
      await loadData()
    } catch (err) {
      onError(err, { fallback: `Failed to run ${type}`, tags: { form: 'admin-partition' } })
    } finally {
      setActionLoading(prev => ({ ...prev, [type]: false }))
    }
  }

  async function confirmPartitionAction() {
    if (!pendingAction) return
    setPendingAction(null)
    setPendingClassifierRange(null)
    setPendingRequestRange(null)
    await handleAction(
      pendingAction,
      pendingClassifierRange || pendingRequestRange
        ? {
            ...(pendingClassifierRange ? { classifierRange: pendingClassifierRange } : {}),
            ...(pendingRequestRange ? { requestRange: pendingRequestRange } : {}),
          }
        : undefined,
    )
  }

  function choosePartitionAction(action: PartitionAction | null) {
    setPendingClassifierRange(null)
    setPendingRequestRange(null)
    setPendingAction(action)
  }

  function chooseClassifierPartitionAction(
    action: PartitionAction,
    range: ClassifierPartitionRange,
  ) {
    setPendingClassifierRange(range)
    setPendingRequestRange(null)
    setPendingAction(action)
  }

  function chooseRequestPartitionAction(action: PartitionAction, range: RequestPartitionRange) {
    setPendingClassifierRange(null)
    setPendingRequestRange(range)
    setPendingAction(action)
  }

  return {
    partitions,
    actionLoading,
    chooseClassifierPartitionAction,
    chooseRequestPartitionAction,
    pendingRequestRange,
    choosePartitionAction,
    confirmPartitionAction,
    error,
    handleAction,
    disconnected,
    loadedAt,
    loadData,
    loading,
    pendingAction,
    pendingClassifierRange,
    status,
  }
}
