'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { useLoadScript } from '@vouchington/script-loader'
import {
  TURNSTILE_SCRIPT_SRC,
  type TurnstileAppearance,
} from '@vouchington/script-loader/turnstile'
import { useTurnstileAction } from './use-turnstile-action'
import {
  TURNSTILE_ALWAYS_APPROVE_TOKEN,
  useTurnstileAlwaysApprove,
} from './use-turnstile-always-approve'
import { getTurnstileSiteKey } from '@/lib/turnstile-config'
import { useRuntimePublicConfig } from '@/lib/runtime-public-config-context'

export interface UseTurnstileTokenReturn {
  /** The current verification token, or `null` until the challenge resolves. */
  token: string | null
  /** Resets the widget and clears the consumed token (call after each submit). */
  reset: () => void
  widgetKey?: number
  /** Callback ref for the widget container `<div>`. */
  containerRef: (node: HTMLDivElement | null) => void
  /** True when the Turnstile script failed to load or the challenge errored. */
  isError: boolean
  /** True when staging Turnstile always-approve is active. */
  alwaysApprove: boolean
}

/**
 * Wraps {@link useTurnstileAction} with the token-state + reset bookkeeping that every
 * content-creation form needs: it owns the token, clears it on expiry/error, and
 * exposes a single `reset()` that both resets the widget and clears the token so
 * the submit button re-disables until a fresh challenge completes.
 *
 * Mirrors the inline wiring in the login form (`web/components/auth/login-form.tsx`)
 * so create forms (post, comment, topic recommendation, community, report) don't
 * each re-implement it. Pair with {@link TurnstileField} for the container markup.
 */
export function useTurnstileToken(
  actionTag: string,
  appearance?: TurnstileAppearance,
): UseTurnstileTokenReturn {
  const runtimePublicConfig = useRuntimePublicConfig()
  const alwaysApprove = useTurnstileAlwaysApprove()
  const [challenge, setChallenge] = useState<{ actionTag: string; token: string } | null>(null)
  const token = challenge?.actionTag === actionTag ? challenge.token : null
  const turnstile = useTurnstileAction({
    actionTag,
    appearance,
    siteKey: getTurnstileSiteKey(runtimePublicConfig),
    enabled: !alwaysApprove,
    onSuccess: challengeToken => setChallenge({ actionTag, token: challengeToken }),
    onExpire: () => setChallenge(null),
    onError: () => setChallenge(null),
  })

  // Before the script loads there is no widget to reset. Resubscribe once
  // on request, bypassing the loader's 30-second failure cache for all fields.
  const [retryScript, setRetryScript] = useState(false)
  useLoadScript(retryScript ? TURNSTILE_SCRIPT_SRC : '', { errorRetryMs: 0 })
  if (retryScript && !turnstile.isError) setRetryScript(false)

  const [widgetKey, setWidgetKey] = useState(0)

  function reset() {
    if (turnstile.isError && !window.turnstile) setRetryScript(true)
    // A failed render may have no widget ID for the loader to reset.
    else if (turnstile.isError) setWidgetKey(key => key + 1)
    else turnstile.reset()
    if (!alwaysApprove) setChallenge(null)
  }

  const reconnect = useEffectEvent(() => {
    if (!alwaysApprove && !token) reset()
  })

  useEffect(() => {
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [])

  return {
    token: alwaysApprove ? TURNSTILE_ALWAYS_APPROVE_TOKEN : token,
    reset,
    widgetKey,
    containerRef: turnstile.ref,
    isError: alwaysApprove ? false : turnstile.isError,
    alwaysApprove,
  }
}
