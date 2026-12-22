'use client'

import { conflictValue, savedWithoutHistory } from './conflict'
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
  const savingRef = useRef(false)

  const loadNamespace = useCallback(async (namespace: string) => {
    const requestId = ++namespaceRequestIdRef.current
    // Intent (which namespace is selected) is written synchronously so the latest caller always
    // wins, even if an older call's fetch resolves later. Only data resolution below is guarded
    // by requestId — guarding these two writes too would let a stale refresh revert the selection.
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
    if (activeNamespaceRef.current !== namespace) return
    // The write committed. Display it even if the follow-up read fails.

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
      if (namespaceRequestIdRef.current === requestId) {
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
    savingRef.current = true
    const requestId = ++namespaceRequestIdRef.current
    setSavingFields(prev => ({ ...prev, [field]: true }))
    try {
      const data = await updateDynamicConfigNamespace(
        namespace,
        { [field]: value },
        { [field]: expected },
      )
      const historyData = await fetchDynamicConfigNamespaceHistory(namespace)
      if (activeNamespaceRef.current === namespace) {
        setDetails(data.namespace)
        setHistory(historyData.history)
        setLoadedAt(new Date().toISOString())
      }
      onSuccess(data.changed ? 'Dynamic config updated' : 'No change to save')
    } catch (err) {
      if (conflictValue(err, field) !== undefined) throw err
      if (savedWithoutHistory(err)) {
        await reloadAppliedField(namespace, field, value, requestId)
        throw err
      }
      onError(err, {
        fallback: 'Failed to update dynamic config',
        tags: { form: 'admin-dynamic-config' },
      })
      throw err
    } finally {
      savingRef.current = false
      setSavingFields(prev => ({ ...prev, [field]: false }))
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
