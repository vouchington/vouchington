'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLoadScript } from '@vouchington/script-loader'
import {
  TURNSTILE_SCRIPT_SRC,
  type TurnstileApi,
  type TurnstileRenderParameters,
} from '@vouchington/script-loader/turnstile'
import { toTurnstileAction } from '@ts-shared/utils/turnstile-action'

/** `interaction-only` shows the widget only when the visitor must act; omit it to always show it. */
export type TurnstileAppearance = 'always' | 'execute' | 'interaction-only'

type TurnstileActionRenderParameters = TurnstileRenderParameters & {
  action: string
  appearance?: TurnstileAppearance
}

interface UseTurnstileActionOptions {
  actionTag: string
  appearance?: TurnstileActionRenderParameters['appearance']
  enabled?: boolean
  onError?: () => void
  onExpire?: () => void
  onSuccess: (token: string) => void
  siteKey: string
}

interface UseTurnstileActionReturn {
  isError: boolean
  ref: (node: HTMLDivElement | null) => void
  reset: () => void
}

export function useTurnstileAction({
  actionTag,
  appearance,
  enabled = true,
  onError,
  onExpire,
  onSuccess,
  siteKey,
}: UseTurnstileActionOptions): UseTurnstileActionReturn {
  const { isLoaded, isError } = useLoadScript(enabled ? TURNSTILE_SCRIPT_SRC : '')
  const widgetIdRef = useRef<string | null>(null)
  const callbacksRef = useRef({ onError, onExpire, onSuccess })
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [widgetError, setWidgetError] = useState(false)

  useEffect(() => {
    callbacksRef.current = { onError, onExpire, onSuccess }
  }, [onError, onExpire, onSuccess])

  const ref = useCallback((node: HTMLDivElement | null) => setContainer(node), [])

  useEffect(() => {
    if (isError) callbacksRef.current.onError?.()
  }, [isError])

  useEffect(() => {
    const turnstile: TurnstileApi | undefined = window.turnstile
    if (!isLoaded || !container || !turnstile) return undefined
    const options: TurnstileActionRenderParameters = {
      sitekey: siteKey,
      action: toTurnstileAction(actionTag),
      ...(appearance ? { appearance } : {}),
      callback: token => {
        setWidgetError(false)
        callbacksRef.current.onSuccess(token)
      },
      'expired-callback': () => callbacksRef.current.onExpire?.(),
      'error-callback': () => {
        setWidgetError(true)
        callbacksRef.current.onError?.()
      },
    }
    const widgetId = turnstile.render(container, options)
    if (widgetId === undefined) {
      let cancelled = false
      queueMicrotask(() => {
        if (!cancelled) setWidgetError(true)
      })
      callbacksRef.current.onError?.()
      return () => {
        cancelled = true
      }
    }
    widgetIdRef.current = widgetId
    return () => {
      widgetIdRef.current = null
      window.turnstile?.remove(widgetId)
    }
  }, [actionTag, appearance, container, isLoaded, siteKey])

  const reset = useCallback(() => {
    const widgetId = widgetIdRef.current
    if (!widgetId) return
    setWidgetError(false)
    window.turnstile?.reset(widgetId)
  }, [])

  return { ref, reset, isError: isError || widgetError }
}
