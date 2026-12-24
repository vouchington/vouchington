'use client'

import { withField, readSavedHistory, readSavedNamespace } from './saved-field'
import { toast } from 'sonner'
import { useTranslations } from '@/lib/i18n/use-translations'
import { readConflict, savedNotApplied } from './conflict'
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

  /** Returns whether a read after the save shows the saved value. */
  async function applySave(
    namespace: string,
    field: string,
    value: DynamicConfigFieldValue,
    requestId: number,
    snapshot?: DynamicConfigNamespace,
  ) {
    if (requestId < selectionId.current || requestId < (fieldIds.current.get(field) ?? 0))
      return false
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
    if (late) return false
    snapshotId.current = requestId
    const fresh = snapshot ?? (await readSavedNamespace(namespace))
    if (fresh && requestId >= selectionId.current && lastAppliedId.current === requestId) {
      setDetails(fresh)
      setLoadedAt(new Date().toISOString())
    }
    return fresh?.config[field] === value
  }

  async function reloadHistory(namespace: string, requestId: number) {
    if (requestId < selectionId.current) return
    const readId = ++historyId.current
    const saved = await readSavedHistory(namespace, t)
    if (saved && historyId.current === readId) setHistory(saved)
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
      await reloadHistory(namespace, requestId)
    } catch (err) {
      const conflict = readConflict(err, field)
      if (conflict || savedNotApplied(err)) {
        if (!conflict && (await applySave(namespace, field, value, requestId))) {
          await reloadHistory(namespace, requestId)
          return
        }
        if (requestId < selectionId.current) {
          toast.error(`${namespace}.${field}`, {
            description: conflict
              ? t('extracted.dynamicConfig.fieldRow.conflict', { value: conflict.description })
              : t('extracted.dynamicConfig.fieldRow.notApplied'),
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
