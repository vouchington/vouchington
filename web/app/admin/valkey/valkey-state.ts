'use client'

import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useEffectEvent, useEffect, useRef, useState } from 'react'
import { fetchCacheGroups } from '@/lib/api/client/valkey'
import type { CacheGroup, FlushConcern } from '@/types/api-responses'
import { isValkeySnapshot, type ValkeySnapshot } from '../stream-snapshots'
import { useSnapshotStream } from '../use-snapshot-stream'
import { useBloomFilterActions, useCacheActions, useFlushActions } from './valkey-action-hooks'

export type PendingValkeyAction =
  | { type: 'rebuild'; target: string }
  | { type: 'clear'; target: string }
  | { type: 'clearAll' }
  | { type: 'flush'; concern: FlushConcern }

export const BLOOM_FILTERS = [
  'url-blocklist',
  'email-blocklist',
  'embedding',
  'entity-cache',
] as const

export const FLUSH_CONCERN_METADATA: Record<
  FlushConcern,
  { description: string; requiresForce: boolean }
> = {
  caches: {
    description: 'Clears all 6 entity cache groups (users, topics, posts, rss, urls, elections).',
    requiresForce: false,
  },
  'recently-viewed': {
    description: 'Clears all recently-viewed history entries.',
    requiresForce: false,
  },
  blooms: {
    description: 'Clears all bloom filter keys. Filters will need to be rebuilt.',
    requiresForce: false,
  },
  'rate-limiter': {
    description: 'Resets all rate limiter state.',
    requiresForce: false,
  },
  'dynamic-config': {
    description: 'Clears all cached dynamic config values.',
    requiresForce: false,
  },
  sessions: {
    description:
      'Clears cached records of sign-outs and role changes. Nobody is signed out, and ended sessions stay ended. Recent role changes can take longer to apply. This cannot be undone.',
    requiresForce: true,
  },
  queues: {
    description: 'Empties every queue. Enqueued jobs will be lost.',
    requiresForce: false,
  },
}

function useValkeyData() {
  const t = useTranslations()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cacheGroups, setCacheGroups] = useState<CacheGroup[]>([])
  const [loadedAt, setLoadedAt] = useState<string | null>(null)
  const revision = useRef(0)
  const loadDataPendingRef = useRef(false)

  async function loadData(silent = false) {
    if (loadDataPendingRef.current) return
    // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare -- intentional: guards against non-boolean truthy values bypassing TypeScript types at runtime
    const silentLoad = silent === true
    if (!silentLoad) setLoading(true)
    await refresh()
  }

  async function refresh() {
    if (loadDataPendingRef.current) return
    loadDataPendingRef.current = true
    const requestRevision = revision.current
    try {
      const cacheGroupsResult = await fetchCacheGroups()
      if (requestRevision === revision.current) {
        setLoadedAt(new Date().toISOString())
        setError(null)
        setCacheGroups(cacheGroupsResult.groups)
      }
    } catch (err) {
      if (requestRevision === revision.current) {
        setError(
          onError(err, { display: 'inline', fallback: t('shared.requestError.cacheGroups') }),
        )
      }
    } finally {
      loadDataPendingRef.current = false
      if (requestRevision === revision.current) setLoading(false)
    }
  }

  const disconnected = useSnapshotStream({
    url: '/api/v1/admin/valkey/stream',
    onSnapshot(event) {
      let parsed: unknown
      const raw: unknown = event.data
      if (typeof raw !== 'string') return
      try {
        parsed = JSON.parse(raw)
      } catch {
        return
      }
      if (!isValkeySnapshot(parsed)) return
      const data: ValkeySnapshot = parsed
      if (data.groups !== null) {
        setCacheGroups(data.groups ?? [])
        revision.current++
        setLoadedAt(new Date().toISOString())
      }
      if (data.errors?.groups) {
        setError(data.errors.groups)
        setLoading(false)
        return
      }
      if (data.groups !== null) setError(null)
      setLoading(false)
    },
  })

  // Load once even when the stream is slow or unavailable.
  const initialRefresh = useEffectEvent(refresh)
  useEffect(() => {
    void initialRefresh()
  }, [])

  return { loading, error, cacheGroups, loadData, loadedAt, disconnected }
}

export function useValkeyAdminState() {
  const [pendingAction, setPendingAction] = useState<PendingValkeyAction | null>(null)
  const { loading, error, cacheGroups, loadData, loadedAt, disconnected } = useValkeyData()
  const { rebuildLoading, handleRebuild } = useBloomFilterActions()
  const { clearLoading, handleClearGroup, handleClearAll } = useCacheActions()
  const { flushLoading, handleFlush } = useFlushActions()

  const confirmAction = async () => {
    if (!pendingAction) return
    setPendingAction(null)
    if (pendingAction.type === 'rebuild') await handleRebuild(pendingAction.target)
    else if (pendingAction.type === 'clear') await handleClearGroup(pendingAction.target)
    else if (pendingAction.type === 'clearAll') await handleClearAll()
    else if (pendingAction.type === 'flush') {
      await handleFlush(
        pendingAction.concern,
        FLUSH_CONCERN_METADATA[pendingAction.concern].requiresForce,
      )
    }
  }

  return {
    cacheGroups,
    clearLoading,
    confirmAction,
    error,
    flushLoading,
    disconnected,
    loadedAt,
    loadData,
    loading,
    pendingAction,
    rebuildLoading,
    setPendingAction,
  }
}
