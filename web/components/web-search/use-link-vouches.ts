'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { bookmarkEntity, unbookmarkEntity } from '@/lib/api/client/bookmarks'
import {
  isEmailVerificationRequired,
  useEmailVerificationRecovery,
} from '@/lib/email-verification-recovery-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import type { UrlVouchResponseBody, UrlVouchSummary } from '@/types/api-responses'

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

/** Holds one vouch state per page, because results can list several addresses of the same page. */
export function useLinkVouches(
  results: WebSearchResultItem[],
): (result: WebSearchResultItem) => LinkVouchState {
  const t = useTranslations()
  const emailRecovery = useEmailVerificationRecovery()
  const { loadingIds, runWithLoadingId } = useLoadingIds()
  const [saved, setSaved] = useState<
    ReadonlyMap<string, { from: UrlVouchSummary; current: UrlVouchSummary; noteRemoved: boolean }>
  >(() => new Map())

  // A refresh replaces only the first results, so the first address of a page has its newest numbers.
  const loaded = new Map<string, UrlVouchSummary>()
  for (const result of results) {
    const key = pageKey(result)
    if (!loaded.has(key)) loaded.set(key, result.vouches)
  }

  const changed = useEffectEvent((event: Event) => {
    const { url_id, vouches } = (event as CustomEvent<UrlVouchResponseBody>).detail
    const from = loaded.get(url_id)
    if (from)
      setSaved(previous =>
        new Map(previous).set(url_id, {
          from,
          current: vouches,
          noteRemoved:
            vouches.viewer_vouch_url_id === null ||
            (previous.get(url_id)?.from === from && previous.get(url_id)?.noteRemoved === true),
        }),
      )
  })
  useEffect(() => {
    window.addEventListener('url-vouch-changed', changed)
    return () => window.removeEventListener('url-vouch-changed', changed)
  }, [])

  return result => {
    const key = pageKey(result)
    const from = loaded.get(key) ?? result.vouches
    const change = saved.get(key)
    const vouches = change?.from === from ? change.current : from
    const vouchedUrlId = vouches.viewer_vouch_url_id

    async function handleToggle() {
      try {
        await runWithLoadingId(key, async () => {
          if (vouchedUrlId === null) await bookmarkEntity('url', result.url.id, 'vouch')
          else await unbookmarkEntity('url', vouchedUrlId, 'vouch')
        })
        const current =
          vouchedUrlId === null
            ? { count: vouches.count + 1, viewer_vouch_url_id: result.url.id }
            : { count: Math.max(0, vouches.count - 1), viewer_vouch_url_id: null }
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
      noteRemoved: change?.from === from && change.noteRemoved,
      isSaving: loadingIds.has(key),
      handleToggle,
    }
  }
}
