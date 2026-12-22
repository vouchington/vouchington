'use client'

import { withField, readSavedNamespace } from './saved-field'
import { toast } from 'sonner'
import { useTranslations } from '@/lib/i18n/use-translations'
import { readConflict, savedWithoutHistory } from './conflict'
import { useCallback, useEffect, useRef, useState } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import {
  fetchDynamicConfigNamespace,
  fetchDynamicConfigNamespaceHistory,
  fetchDynamicConfigNamespaces,
  updateDynamicConfigNamespace,
  type DynamicConfigFieldValue,
  type DynamicConfigHistoryEntry,
  type DynamicConfigNamespace,
  type DynamicConfigNamespaceSummary,
} from '@/lib/api/client/dynamic-config'

export function useDynamicConfigState() {
  const t = useTranslations()
  const [namespaces, setNamespaces] = useState<DynamicConfigNamespaceSummary[]>([])
  const [activeNamespace, setActiveNamespace] = useState<string | null>(null)
  const [details, setDetails] = useState<DynamicConfigNamespace | null>(null)
  const [loadedAt, setLoadedAt] = useState<string | null>(null)
  const [history, setHistory] = useState<DynamicConfigHistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [savingFields, setSavingFields] = useState<Record<string, boolean>>({})
  const activeNamespaceRef = useRef<string | null>(null)
  const namespaceRequestIdRef = useRef(0)
  const fetchingRef = useRef(false)
  const savingRef = useRef(0)
  // A later rejection must not invalidate an earlier successful snapshot.
  // A namespace selection supersedes both the snapshot and its inline feedback.
  const snapshotId = useRef(0)
  const selectionId = useRef(0)
  const fieldIds = useRef(new Map<string, number>())
  const lastAppliedId = useRef(0)
  const historyId = useRef(0)

  const loadNamespace = useCallback(async (namespace: string) => {
    const requestId = ++namespaceRequestIdRef.current
    // Record selection before fetching so stale responses cannot revert it.
    selectionId.current = requestId
    fieldIds.current.clear()
    historyId.current++
    snapshotId.current = requestId
    activeNamespaceRef.current = namespace
    setActiveNamespace(namespace)
    const [detailsData, historyData] = await Promise.all([
      fetchDynamicConfigNamespace(namespace),
      fetchDynamicConfigNamespaceHistory(namespace),
    ])
    if (namespaceRequestIdRef.current === requestId) {
      setDetails(detailsData.namespace)
      setHistory(historyData.history)
      setLoadedAt(new Date().toISOString())
    }
  }, [])

  const loadData = useCallback(async () => {
    if (fetchingRef.current || savingRef.current) return
    fetchingRef.current = true
    setLoading(true)
    try {
      const data = await fetchDynamicConfigNamespaces()
      setNamespaces(data.namespaces)
      const currentNamespace = activeNamespaceRef.current
      const nextNamespace =
        currentNamespace && data.namespaces.some(item => item.namespace === currentNamespace)
          ? currentNamespace
          : data.namespaces[0]?.namespace
      if (nextNamespace) await loadNamespace(nextNamespace)
    } catch (err) {
      onError(err, {
        fallback: 'Failed to load dynamic config',
        tags: { form: 'admin-dynamic-config' },
      })
    } finally {
      fetchingRef.current = false
      setLoading(false)
    }
  }, [loadNamespace])

  useEffect(() => {
    queueMicrotask(loadData)
  }, [loadData])

  const selectNamespace = async (namespace: string) => {
    if (namespace === activeNamespaceRef.current) return
    setLoading(true)
    try {
      await loadNamespace(namespace)
    } catch (err) {
      onError(err, {
        fallback: 'Failed to load dynamic config namespace',
        tags: { form: 'admin-dynamic-config' },
      })
    } finally {
      setLoading(false)
    }
  }

  async function applySave(
    namespace: string,
    field: string,
    value: DynamicConfigFieldValue,
    requestId: number,
    snapshot?: DynamicConfigNamespace,
  ) {
    if (requestId < selectionId.current || requestId < (fieldIds.current.get(field) ?? 0)) return
    fieldIds.current.set(field, requestId)
    lastAppliedId.current = requestId
    // Commit order can differ from request order. A late save owns only its field.
    const late = requestId < snapshotId.current
    if (late || !snapshot)
      setDetails(prev =>
        prev?.namespace === namespace
          ? withField(prev, field, snapshot?.config[field] ?? value)
          : prev,
      )
    if (late) return
    snapshotId.current = requestId
    const fresh = snapshot ?? (await readSavedNamespace(namespace))
    if (fresh && requestId >= selectionId.current && lastAppliedId.current === requestId) {
      setDetails(fresh)
      setLoadedAt(new Date().toISOString())
    }
  }

  const updateField = async (
    field: string,
    value: DynamicConfigFieldValue,
    expected: DynamicConfigFieldValue,
  ) => {
    const namespace = activeNamespaceRef.current
    if (!namespace) return
    savingRef.current++
    const requestId = ++namespaceRequestIdRef.current
    setSavingFields(prev => ({ ...prev, [`${namespace}.${field}`]: true }))
    try {
      const data = await updateDynamicConfigNamespace(
        namespace,
        { [field]: value },
        { [field]: expected },
      )
      onSuccess(data.changed ? 'Dynamic config updated' : 'No change to save')
      await applySave(namespace, field, value, requestId, data.namespace)
      if (requestId < selectionId.current) return
      const readId = ++historyId.current
      try {
        const historyData = await fetchDynamicConfigNamespaceHistory(namespace)
        if (historyId.current === readId) setHistory(historyData.history)
      } catch (err) {
        onError(err, {
          fallback: t(
            'extracted.communities.communityAgentPromptHistory.failedToLoadHistory_eeddd17d',
          ),
          tags: { form: 'admin-dynamic-config' },
        })
      }
    } catch (err) {
      const conflict = readConflict(err, field)
      if (conflict || savedWithoutHistory(err)) {
        if (!conflict) await applySave(namespace, field, value, requestId)
        if (requestId < selectionId.current) {
          toast.error(`${namespace}.${field}`, {
            description: conflict
              ? t('extracted.dynamicConfig.fieldRow.conflict', { value: conflict.description })
              : t('extracted.dynamicConfig.fieldRow.historyMissing'),
          })
        }
        throw err
      }
      onError(err, {
        fallback: 'Failed to update dynamic config',
        tags: { form: 'admin-dynamic-config' },
      })
      throw err
    } finally {
      savingRef.current--
      setSavingFields(prev => ({ ...prev, [`${namespace}.${field}`]: false }))
    }
  }

  return {
    activeNamespace,
    details,
    history,
    loadData,
    loadedAt,
    loading,
    namespaces,
    savingFields,
    selectNamespace,
    updateField,
  }
}
