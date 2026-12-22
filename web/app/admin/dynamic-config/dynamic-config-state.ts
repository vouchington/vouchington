'use client'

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

  const loadNamespace = useCallback(async (namespace: string) => {
    const requestId = ++namespaceRequestIdRef.current
    // Intent (which namespace is selected) is written synchronously so the latest caller always
    // wins, even if an older call's fetch resolves later. Only data resolution below is guarded
    // by requestId — guarding these two writes too would let a stale refresh revert the selection.
    selectionId.current = requestId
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

  async function reloadAppliedField(
    namespace: string,
    field: string,
    value: DynamicConfigFieldValue,
    requestId: number,
  ) {
    if (requestId < snapshotId.current) return
    snapshotId.current = requestId
    setDetails(prev =>
      prev?.namespace === namespace
        ? {
            ...prev,
            config: { ...prev.config, [field]: value },
            fields: prev.fields.map(item => (item.name === field ? { ...item, value } : item)),
          }
        : prev,
    )
    try {
      const fresh = await fetchDynamicConfigNamespace(namespace)
      if (snapshotId.current === requestId) {
        setDetails(fresh.namespace)
        setLoadedAt(new Date().toISOString())
      }
    } catch (err) {
      onError(err, {
        fallback: 'Failed to load dynamic config namespace',
        tags: { form: 'admin-dynamic-config' },
      })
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
      if (requestId < snapshotId.current) return
      snapshotId.current = requestId
      setDetails(data.namespace)
      setLoadedAt(new Date().toISOString())
      try {
        const historyData = await fetchDynamicConfigNamespaceHistory(namespace)
        if (snapshotId.current === requestId) setHistory(historyData.history)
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
        if (!conflict) await reloadAppliedField(namespace, field, value, requestId)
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
