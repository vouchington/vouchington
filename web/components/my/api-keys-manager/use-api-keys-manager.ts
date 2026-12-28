import { useState, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { createApiKey, getApiKeys, revokeApiKey, rotateApiKey } from '@/lib/api/client/api-keys'
import onError from '@/lib/on-error/on-error'
import type { ApiKey } from '@/types/api-keys'
import type { ScopeCatalogResponse } from '@/types/scopes'
import { useApiKeyScopeSelection } from './use-api-key-scope-selection'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ListResponse } from '@/types/api-responses'
import { useOptionalAuth } from '@/lib/auth/context'
import { rotatedKeyState } from './rotated-key-state'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { useFreshAuthentication } from '../use-fresh-authentication'
export function useApiKeysManager(
  scopeCatalog: ScopeCatalogResponse,
  initialData: ListResponse<ApiKey>,
) {
  const t = useTranslations()
  const authentication = useFreshAuthentication()
  const auth = useOptionalAuth()
  const isAdministrator = auth?.currentUser?.roles?.includes('administrator') ?? false
  const [lifetimeChoice, setLifetimeChoice] = useState<30 | 90 | 365 | null | undefined>()
  const lifetimeDays = lifetimeChoice === undefined ? (isAdministrator ? 30 : 90) : lifetimeChoice
  const [rotatingIds, setRotatingIds] = useState(new Set<string>())
  const pagination = usePaginatedList(
    initialData,
    '/api/v1/my/api-keys',
    {},
    {
      loadPage: after => getApiKeys({ after }),
    },
  )
  const [createdKeys, setCreatedKeys] = useState<ApiKey[]>([])
  const [locallyRevokedAtById, setLocallyRevokedAtById] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  )
  const keysById = new Map<string, ApiKey>()
  for (const key of [...createdKeys, ...pagination.pages.flatMap(page => page.results)]) {
    if (keysById.has(key.id)) continue
    const locallyRevokedAt = locallyRevokedAtById.get(key.id)
    keysById.set(key.id, locallyRevokedAt ? { ...key, revoked_at: locallyRevokedAt } : key)
  }
  const keys = [...keysById.values()]
  const [loadError, setLoadError] = useState(false)
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [creating, setCreating] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const { selection, resetSelection } = useApiKeyScopeSelection(scopeCatalog, isAdministrator)
  const [submitting, setSubmitting] = useState(false)
  const [newRawKey, setNewRawKey] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // ast-grep-ignore: web-row-swap-needs-focus -- ApiKeysManager calls useRowFocus with this id
  const [confirmingRevokeId, setConfirmingRevokeId] = useState<string | null>(null)
  const [revokingIds, setRevokingIds] = useState(new Set<string>())
  async function handleCreate() {
    if (!newLabel.trim()) {
      toast.error(t('extracted.my.apiKeysManager.pleaseEnterALabelForThe_629f978b'))
      return
    }
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    setSubmitting(true)
    try {
      const result = await createApiKey(
        newLabel.trim(),
        selection.keyType,
        [...selection.permissions],
        lifetimeDays,
        reAuthToken,
      )
      setCreatedKeys(prev => [result.api_key, ...prev.filter(key => key.id !== result.api_key.id)])
      setNewRawKey(result.raw_key)
      setCreating(false)
      setNewLabel('')
      resetSelection()
    } catch (err) {
      /* c8 ignore next -- error path requires injecting an API key creation failure */
      onError(err, { fallback: t('extracted.my.apiKeysManager.failedToCreateApiKey_f38e2ce7') })
    } finally {
      setSubmitting(false)
    }
  }
  async function handleRotate(id: string) {
    const reAuthToken = await authentication.requestAuthentication()
    if (!reAuthToken) return
    setRotatingIds(prev => new Set(prev).add(id))
    try {
      const result = await rotateApiKey(id, reAuthToken)
      setNewRawKey(result.raw_key)
      setCreatedKeys(prev =>
        rotatedKeyState(
          prev,
          keys.find(key => key.id === id),
          result.api_key,
          Date.now(),
        ),
      )
      const page = await getApiKeys().catch(() => {
        setLoadError(true)
        return null
      })
      if (page) {
        setCreatedKeys(prev => [
          result.api_key,
          ...page.results.filter(key => key.id !== result.api_key.id),
          ...prev.filter(
            key => key.id !== result.api_key.id && !page.results.some(row => row.id === key.id),
          ),
        ])
        setLoadError(false)
      }
    } catch (err) {
      onError(err, { fallback: t('settings.apiKeys.rotationFailed') })
    } finally {
      setRotatingIds(prev => new Set([...prev].filter(value => value !== id)))
    }
  }
  async function handleRevoke(id: string) {
    setRevokingIds(prev => new Set(prev).add(id))
    try {
      await revokeApiKey(id)
      const revokedAt = new Date().toISOString()
      setLocallyRevokedAtById(prev => new Map(prev).set(id, revokedAt))
      setConfirmingRevokeId(current => (current === id ? null : current))
      toast.success(t('extracted.my.apiKeysManager.apiKeyRevoked_be38cb67'))
    } catch (err) {
      /* c8 ignore next -- error path requires injecting an API key revoke failure */
      onError(err, { fallback: t('extracted.my.apiKeysManager.failedToRevokeApiKey_799ea7e5') })
    } finally {
      setRevokingIds(prev => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current)
    }
  }, [])
  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current)
      copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error(t('extracted.my.apiKeysManager.failedToCopyToClipboard_978a1dc5'))
    }
  }
  return {
    reauthDialogProps: authentication.dialogProps,
    keys,
    isAdministrator,
    lifetimeDays,
    setLifetimeDays: setLifetimeChoice,
    rotatingIds,
    handleRotate,
    loadError,
    creating,
    setCreating,
    newLabel,
    setNewLabel,
    selection,
    resetSelection,
    submitting,
    newRawKey,
    setNewRawKey,
    copied,
    confirmingRevokeId,
    setConfirmingRevokeId,
    revokingIds,
    handleCreate,
    handleRevoke,
    handleCopy,
    pagination,
  }
}
