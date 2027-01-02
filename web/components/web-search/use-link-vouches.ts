'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import { useOptionalAuth } from '@/lib/auth/context'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import type { UrlVouchResponseBody, UrlVouchSummary } from '@/types/api-responses'
import { withViewerVouch } from './with-viewer-vouch'

export interface LinkVouchState {
  noteRemoved?: boolean
  vouches: UrlVouchSummary
  isSaving: boolean
  handleToggle: () => Promise<void>
}

type WebSearchResultItem = {
  url: { id: string; canonical_url_id?: string | null }
  title: string | null
  vouches: UrlVouchSummary
}
function pageKey({ url }: WebSearchResultItem): string {
  return url.canonical_url_id ?? url.id
}

interface SavedChange {
  viewerId: string | undefined
  from: UrlVouchSummary
  current: UrlVouchSummary
  noteRemoved: boolean
}

/** Newer numbers that hold the saved change. Numbers read before the save do not, and must not undo it. */
function includesChange(loaded: UrlVouchSummary, { from, current }: SavedChange): boolean {
  return (
    loaded !== from &&
    (loaded.viewer_vouch_url_id === null) === (current.viewer_vouch_url_id === null)
  )
}

/** Holds one vouch state per page, because results can list several addresses of the same page. */
export function useLinkVouches(
  results: WebSearchResultItem[],
): (result: WebSearchResultItem) => LinkVouchState {
  const t = useTranslations()
  const viewerId = useOptionalAuth()?.currentUser?.id
  const emailRecovery = useEmailVerificationRecovery()
  const { loadingIds, runWithLoadingId } = useLoadingIds()
  const [saved, setSaved] = useState<ReadonlyMap<string, SavedChange>>(() => new Map())

  // A refresh replaces only the first results, so the first address of a page has its newest numbers.
  const loaded = new Map<string, UrlVouchSummary>()
  for (const result of results) {
    const key = pageKey(result)
    if (!loaded.has(key)) loaded.set(key, result.vouches)
  }

  // Once a refresh holds the change, later refreshes are the truth again. A change belongs to the
  // viewer who made it, and signing in as someone else in another tab refreshes this one in place.
  const pending = [...saved].filter(([key, change]) => {
    if (change.viewerId !== viewerId) return false
    const now = loaded.get(key)
    return !now || !includesChange(now, change)
  })
  if (pending.length < saved.size) setSaved(new Map(pending))

  const changed = useEffectEvent((event: Event) => {
    const { url_id, vouches } = (event as CustomEvent<UrlVouchResponseBody>).detail
    const from = loaded.get(url_id)
    if (from)
      setSaved(previous =>
        new Map(previous).set(url_id, {
          viewerId,
          from,
          current: vouches,
          noteRemoved:
            vouches.viewer_vouch_url_id === null || previous.get(url_id)?.noteRemoved === true,
        }),
      )
  })
  useEffect(() => {
    window.addEventListener('url-vouch-changed', changed)
    return () => window.removeEventListener('url-vouch-changed', changed)
  }, [])

  function currentVouches(result: WebSearchResultItem): UrlVouchSummary {
    const key = pageKey(result)
    const from = loaded.get(key) ?? result.vouches
    const change = saved.get(key)
    if (!change) return from
    return change.from === from
      ? change.current
      : withViewerVouch(from, change.current.viewer_vouch_url_id)
  }
  const latestVouches = useRef(currentVouches)
  useEffect(() => {
    latestVouches.current = currentVouches
  })

  return result => {
    const key = pageKey(result)
    const vouches = currentVouches(result)
    const vouchedUrlId = vouches.viewer_vouch_url_id

    async function handleToggle() {
      try {
        await runWithLoadingId(key, async () => {
          if (vouchedUrlId === null) await bookmarkEntity('url', result.url.id, 'vouch')
          else await unbookmarkEntity('url', vouchedUrlId, 'vouch')
        })
        // The page may have refreshed while this saved, so count from the numbers it shows now.
        const current = withViewerVouch(
          latestVouches.current(result),
          vouchedUrlId === null ? result.url.id : null,
        )
        window.dispatchEvent(
          new CustomEvent<UrlVouchResponseBody>('url-vouch-changed', {
            detail: { title: result.title, url_id: key, vouches: current },
          }),
        )
      } catch (err) {
        if (isEmailVerificationRequired(err)) emailRecovery?.openEmailVerificationRecovery()
        else onError(err, { fallback: t('shared.webSearch.vouch.failed') })
      }
    }

    return {
      vouches,
      noteRemoved: saved.get(key)?.noteRemoved,
      isSaving: loadingIds.has(key),
      handleToggle,
    }
  }
}
