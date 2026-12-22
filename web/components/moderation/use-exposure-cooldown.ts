'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useState, useEffect, useEffectEvent, useRef } from 'react'
import {
  recordMediaReveal,
  getExposureState,
  type RecordRevealBody,
} from '@/lib/api/client/moderation-exposure'
import onError from '@/lib/on-error'
import type { ExposureState } from '@/types/moderation-exposure'
import type { UseExposureCooldownReturn } from './use-exposure-cooldown.types'

export type { UseExposureCooldownReturn } from './use-exposure-cooldown.types'

/**
 * Tracks a moderator's disturbing-media exposure within the current session window.
 * Hydrates from the server on mount (so the pause survives a page reload).
 * Records each reveal via the API and fires a break prompt when the threshold is reached.
 */
export function useExposureCooldown(): UseExposureCooldownReturn {
  const t = useTranslations()
  const [exposureState, setExposureState] = useState<ExposureState | null>(null)
  const [exposureStateIsStale, setExposureStateIsStale] = useState(true)
  const [revealPending, setRevealPending] = useState(false)
  const [showBreakPrompt, setShowBreakPrompt] = useState(false)
  const revealBlockedRef = useRef(true)
  const exposureRequestRevisionRef = useRef(0)
  const revealOutcomeRevisionRef = useRef(0)

  const loadFailureMessage = useEffectEvent(() =>
    t('extracted.actions.failedToLoadExposureState_71cb9909'),
  )
  useEffect(() => {
    const requestRevision = ++exposureRequestRevisionRef.current
    const observedRevealOutcomeRevision = revealOutcomeRevisionRef.current
    getExposureState()
      .then(res => {
        if (
          requestRevision !== exposureRequestRevisionRef.current ||
          observedRevealOutcomeRevision !== revealOutcomeRevisionRef.current
        ) {
          return
        }
        setExposureState(res.exposure)
        setExposureStateIsStale(false)
        setShowBreakPrompt(res.exposure.in_cooldown)
        revealBlockedRef.current = res.exposure.in_cooldown
      })
      .catch((err: unknown) => {
        if (
          requestRevision !== exposureRequestRevisionRef.current ||
          observedRevealOutcomeRevision !== revealOutcomeRevisionRef.current
        ) {
          return
        }
        setExposureStateIsStale(true)
        revealBlockedRef.current = true
        onError(err, { fallback: loadFailureMessage() })
      })
  }, [])

  async function refreshExposureState() {
    const requestRevision = ++exposureRequestRevisionRef.current
    const observedRevealOutcomeRevision = revealOutcomeRevisionRef.current
    try {
      const res = await getExposureState()
      if (
        requestRevision !== exposureRequestRevisionRef.current ||
        observedRevealOutcomeRevision !== revealOutcomeRevisionRef.current
      ) {
        return
      }
      setExposureState(res.exposure)
      setExposureStateIsStale(false)
      setShowBreakPrompt(res.exposure.in_cooldown)
      revealBlockedRef.current = res.exposure.in_cooldown
    } catch (err) {
      if (
        requestRevision !== exposureRequestRevisionRef.current ||
        observedRevealOutcomeRevision !== revealOutcomeRevisionRef.current
      ) {
        return
      }
      setExposureStateIsStale(true)
      revealBlockedRef.current = true
      onError(err, { fallback: t('extracted.actions.failedToLoadExposureState_71cb9909') })
    }
  }

  function recordReveal(body: RecordRevealBody) {
    if (revealBlockedRef.current) return
    revealBlockedRef.current = true
    setRevealPending(true)
    ++exposureRequestRevisionRef.current

    recordMediaReveal(body)
      .then(res => {
        ++revealOutcomeRevisionRef.current
        setExposureState(res.exposure)
        setExposureStateIsStale(false)
        setShowBreakPrompt(res.exposure.in_cooldown)
        revealBlockedRef.current = res.exposure.in_cooldown
      })
      .catch((err: unknown) => {
        ++revealOutcomeRevisionRef.current
        setExposureStateIsStale(true)
        revealBlockedRef.current = true
        onError(err, { fallback: t('extracted.actions.failedToRecordReveal_4e3ab5a2') })
        void refreshExposureState()
      })
      .finally(() => setRevealPending(false))
  }

  function dismissBreakPrompt() {
    const cooldownEndsAt = exposureState?.cooldown_ends_at
    const cooldownEndsAtMs = cooldownEndsAt ? new Date(cooldownEndsAt).getTime() : Number.NaN
    if (
      !exposureState?.in_cooldown ||
      !Number.isFinite(cooldownEndsAtMs) ||
      Date.now() < cooldownEndsAtMs
    ) {
      return
    }

    setExposureStateIsStale(true)
    revealBlockedRef.current = true
    void refreshExposureState()
  }

  return {
    exposureState,
    exposureStateIsStale,
    revealBlocked: exposureStateIsStale || revealPending || (exposureState?.in_cooldown ?? false),
    recordReveal,
    refreshExposureState,
    dismissBreakPrompt,
    showBreakPrompt,
  }
}
