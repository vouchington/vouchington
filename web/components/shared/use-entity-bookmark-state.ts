'use client'
import { mayHaveCommitted } from '@/lib/api/write-outcome'
import { useEffect, useId, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { bookmarkEntity, getEntityBookmarks, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { emitBookmarkChange, onBookmarkChange } from '@/hooks/use-bookmark-invalidation'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { isRateLimitError } from '@vouchington/api-client'
import { getRateLimitMessage } from '@/lib/api/rate-limit-error'
import { getRelationLimitMessage } from '@/lib/api/relation-limit-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { toastError } from '@/lib/on-error'

// Mirrors backend/services/bookmarks/upsert.mts IMPLICIT_UNFOLLOW — adding a mute/block
// on these entity:predicate pairs causes the server to also remove the follow relation.
const IMPLICIT_UNFOLLOW: Record<string, string> = {
  'topic:mute': 'follow',
  'topic:block': 'follow',
  'user:block': 'follow',
  'rss_feed:mute': 'follow',
  'community:proxy_mute': 'proxy_follow',
}
interface BookmarkButtonState {
  key: string
  initialActive: boolean | undefined
  isActive: boolean
  isPending: boolean
  didLoadInitial: boolean
}
export function useEntityBookmarkState({
  entityType,
  entityId,
  resolvedPredicate,
  initialActive,
  resolvedErrorLabel,
  onChange,
  onResolved,
}: {
  entityType: string
  entityId: string
  resolvedPredicate: string
  initialActive?: boolean
  resolvedErrorLabel: string
  onResolved?: (active: boolean) => void
  onChange?: (isActive: boolean) => void
}) {
  const t = useTranslations()
  const instanceId = useId()
  const bookmarkKey = `${entityType}:${entityId}:${resolvedPredicate}`
  const [storedBookmarkState, setStoredBookmarkState] = useState<BookmarkButtonState>(() =>
    makeBookmarkState(bookmarkKey, initialActive),
  )
  const didHydrate = useDidHydrate()
  // Reset during render when the bookmark or its server-provided initial value changes.
  const bookmarkState =
    storedBookmarkState.key === bookmarkKey && storedBookmarkState.initialActive === initialActive
      ? storedBookmarkState
      : makeBookmarkState(bookmarkKey, initialActive)
  if (bookmarkState !== storedBookmarkState) setStoredBookmarkState(bookmarkState)
  const { isActive, isPending, didLoadInitial } = bookmarkState
  const canToggle = didHydrate && didLoadInitial
  useEffect(() => {
    if (didLoadInitial) return undefined
    let cancelled = false
    getEntityBookmarks(entityType, entityId)
      .then(response => {
        if (cancelled) return
        onResolved?.(response.bookmarks[resolvedPredicate] === true)
        setStoredBookmarkState(state => ({
          ...state,
          key: bookmarkKey,
          isActive: response.bookmarks[resolvedPredicate] === true,
          isPending: false,
          didLoadInitial: true,
        }))
      })
      .catch(() => {
        if (cancelled) return
        setStoredBookmarkState(state => ({ ...state, didLoadInitial: state.key === bookmarkKey }))
      })
    return () => {
      cancelled = true
    }
  }, [bookmarkKey, didLoadInitial, entityId, entityType, resolvedPredicate, onResolved])
  useEffect(() => {
    let cancelFetch: (() => void) | undefined
    const unsubscribe = onBookmarkChange(entityType, entityId, (changedPredicate, sourceId) => {
      if (sourceId === instanceId) return
      if (changedPredicate !== resolvedPredicate) return
      cancelFetch?.()
      let cancelled = false
      cancelFetch = () => {
        cancelled = true
      }
      getEntityBookmarks(entityType, entityId)
        .then(response => {
          if (cancelled) return
          setStoredBookmarkState(state =>
            state.key === bookmarkKey
              ? { ...state, isActive: response.bookmarks[resolvedPredicate] === true }
              : state,
          )
        })
        .catch(Sentry.captureException)
    })
    return () => {
      unsubscribe()
      cancelFetch?.()
    }
  }, [bookmarkKey, entityType, entityId, resolvedPredicate, instanceId])
  const handleToggle = async () => {
    if (isPending || !canToggle) return
    const next = !isActive
    setStoredBookmarkState(state =>
      state.key === bookmarkKey ? { ...state, isActive: next, isPending: true } : state,
    )
    try {
      if (next) {
        await bookmarkEntity(entityType, entityId, resolvedPredicate)
      } else {
        await unbookmarkEntity(entityType, entityId, resolvedPredicate)
      }
    } catch (err) {
      // A committed block also removed the follow. Confirm it before
      // rolling back either control or leaving the posts visible.
      if (entityType === 'user' && resolvedPredicate === 'block' && mayHaveCommitted(err)) {
        const current = await getEntityBookmarks(entityType, entityId).catch((err_: unknown) => {
          Sentry.captureException(err_)
          return undefined
        })
        if (current && (current.bookmarks.block === true) === next) {
          publish()
          return
        }
      }
      rollback(err)
      return
    } finally {
      setStoredBookmarkState(state =>
        state.key === bookmarkKey ? { ...state, isPending: false } : state,
      )
    }
    publish()

    function publish() {
      emitBookmarkChange(entityType, entityId, resolvedPredicate, instanceId)
      if (next) {
        const implicitUnfollow = IMPLICIT_UNFOLLOW[`${entityType}:${resolvedPredicate}`]
        if (implicitUnfollow) {
          emitBookmarkChange(entityType, entityId, implicitUnfollow, instanceId)
        }
      }
      onChange?.(next)
    }
    function rollback(err: unknown) {
      setStoredBookmarkState(state =>
        state.key === bookmarkKey ? { ...state, isActive: !next } : state,
      )
      toastError(
        err,
        getRelationLimitMessage(err, resolvedPredicate, t) ??
          (isRateLimitError(err)
            ? getRateLimitMessage(err)
            : t('extracted.shared.entityBookmarkButton.failedToUpdateLabelPleaseTry_fa7fe6f1', {
                label: resolvedErrorLabel,
              })),
      )
    }
  }
  return { isActive, isPending, canToggle, handleToggle }
}

function makeBookmarkState(key: string, initialActive?: boolean): BookmarkButtonState {
  return {
    key,
    initialActive,
    isActive: initialActive ?? false,
    isPending: false,
    didLoadInitial: initialActive !== undefined,
  }
}
