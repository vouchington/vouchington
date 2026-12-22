'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useEffect, useEffectEvent } from 'react'
import type { DataRequest } from '@/types/api-responses'
import { createDownloadLinkRetry, needsDownloadLinkRetry } from './data-request-download-link-retry'
import { createClosedStatusProbeRetry } from './data-request-stream-probe-retry'
import { createRecoverableEventSource } from '@/lib/auth/recoverable-event-source'
import { shouldKeepStreamReconnecting } from './data-request-stream-transport'
import { loadDataRequest, parseStreamPayload, type StreamPayload } from './data-request-utils'

const TERMINAL_STATUSES = new Set(['ready', 'failed', 'expired'])

interface UseDataRequestStreamOptions {
  userId: string
  request: DataRequest | null
  applyRequest: (data: DataRequest | null) => void
  setError: (error: string | null) => void
}

export function useDataRequestStream({
  userId,
  request,
  applyRequest,
  setError,
}: UseDataRequestStreamOptions): void {
  const translate = useTranslations()
  const t = useEffectEvent(translate)
  const currentRequest = useEffectEvent(() => request)
  const matchesCurrentIdentity = useEffectEvent(
    (streamUserId: string, streamRequestId: string) =>
      userId === streamUserId && request?.id === streamRequestId,
  )
  const applyCurrentRequest = useEffectEvent(applyRequest)
  const setCurrentError = useEffectEvent(setError)

  const requestId = request?.id
  const isStreamActive = Boolean(
    request && (request.status === 'pending' || request.status === 'processing'),
  )

  useEffect(() => {
    if (!isStreamActive) return undefined

    let active = true
    const isCurrent = () => active && matchesCurrentIdentity(userId, requestId!)
    let probeInFlight = false
    const probeRetry = createClosedStatusProbeRetry()
    const downloadLinkRetry = createDownloadLinkRetry({
      isCurrent,
      load: () => loadDataRequest(userId),
      apply: updated => applyCurrentRequest(updated),
      onExhausted: () => setCurrentError(t('extracted.actions.downloadLinkUnavailable_f82127be')),
    })

    const streamUrl = `/api/v1/users/${userId}/data-request/stream?request_id=${encodeURIComponent(requestId!)}`
    const stream = createRecoverableEventSource({
      url: streamUrl,
      eventName: 'status',
      isCurrent,
      onEvent: onStatus,
      onError: onSseError,
    })

    function onStatus(event: MessageEvent) {
      if (!isCurrent()) return
      const data = parseStreamPayload(event.data)
      if (!data) return

      loadDataRequest(userId)
        .then(updated => {
          if (!isCurrent()) return
          applyStreamUpdate(data, updated)
        })
        .catch(() => {
          if (isCurrent()) applyStreamFallback(data)
        })
    }

    function applyStreamUpdate(data: StreamPayload, updated: DataRequest | null) {
      if (TERMINAL_STATUSES.has(data.status) && shouldKeepStreamReconnecting(updated)) {
        applyTerminalPayload(data)
        return
      }
      if (needsDownloadLinkRetry(updated)) {
        downloadLinkRetry.schedule()
        return
      }
      applyCurrentRequest(
        updated && data.download_url && !updated.download_url
          ? { ...updated, download_url: data.download_url }
          : updated,
      )
    }

    function applyTerminalPayload(data: StreamPayload) {
      if (data.status === 'ready' && !data.download_url) {
        downloadLinkRetry.schedule()
        return
      }
      const latestRequest = currentRequest()
      if (!latestRequest) return
      applyCurrentRequest({
        ...latestRequest,
        status: data.status,
        download_url: data.download_url ?? latestRequest.download_url,
      })
      if (data.status === 'failed')
        setCurrentError(t('extracted.actions.yourDataExportFailedPleaseTry_bb265bc6'))
      else setCurrentError(null)
    }

    function applyStreamFallback(data: StreamPayload) {
      const latestRequest = currentRequest()
      if (!latestRequest) return
      if (data.status === 'failed') {
        applyCurrentRequest({ ...latestRequest, status: data.status })
        setCurrentError(t('extracted.actions.yourDataExportFailedPleaseTry_bb265bc6'))
      } else if (data.status === 'ready' && !data.download_url) {
        downloadLinkRetry.schedule()
      } else {
        applyCurrentRequest({
          ...latestRequest,
          status: data.status,
          download_url: data.download_url ?? latestRequest.download_url,
        })
        setCurrentError(null)
      }
    }

    // Any `error` event — a bare connection drop or the server's named timeout event
    // (the stream cycles on a short cap; see docs/development/runtime-timeouts.md) — is
    // recovered from durable state, not treated as user-facing failure. `EventSource`
    // reconnects natively as long as `close()` is not called, so a routine cycle stays warm.
    function onSseError(source: EventSource) {
      if (!isCurrent() || !stream.isCurrentSource(source) || probeInFlight || probeRetry.pending)
        return
      probeInFlight = true
      loadDataRequest(userId)
        .then(updated => {
          if (!isCurrent() || !stream.isCurrentSource(source)) return
          probeRetry.reset()
          // `!updated` (e.g. a 404 — the export was deleted mid-stream) falls through to the
          // same no-op as pending/processing: EventSource keeps reconnecting with no user-visible
          // feedback. Accepted trade-off, not an oversight — pre-dates this change.
          if (shouldKeepStreamReconnecting(updated)) {
            // A 401 closes native EventSource permanently. The successful status probe above
            // has recovered authentication, so replace only a closed stream. An ordinary drop
            // stays CONNECTING and retains the browser's built-in reconnect behavior.
            if (updated) stream.recoverClosed(source)
            return
          }
          if (needsDownloadLinkRetry(updated)) {
            downloadLinkRetry.schedule()
            return
          }
          applyCurrentRequest(updated)
          stream.close()
        })
        .catch((err: unknown) => {
          if (!isCurrent() || !stream.isCurrentSource(source)) return
          if (
            probeRetry.handleFailure(err, source, () => {
              if (isCurrent() && stream.isCurrentSource(source)) onSseError(source)
            })
          )
            return
          setCurrentError(t('extracted.actions.failedToTrackExportStatusPlease_62a74965'))
          stream.close()
        })
        .finally(() => {
          probeInFlight = false
        })
    }

    return () => {
      active = false
      probeRetry.clear()
      stream.close()
      downloadLinkRetry.clear()
    }
  }, [isStreamActive, requestId, userId])
}
