import Sentry from './sentry.mts'
import { logger } from '@ts-shared/utils/logger'
import { shouldLogToConsole } from './should-log-to-console.mts'
import { consoleContext } from './console-format.mts'

const sentryThrottleMs = 10_000
const lastSentryReportByClientCommand = new Map<string, number>()

export type ValkeySaturationContext = {
  client: string
  command: string
  attempt: number
}

/**
 * Record a single Valkey inflight-saturation retry attempt.
 * Emits a throttled warning in deployed services, adds a Sentry breadcrumb so the
 * retry trail is visible when a subsequent onError() call fires, and captures
 * an alertable warning event for saturation monitoring.
 */
export function recordValkeySaturation(context: ValkeySaturationContext): void {
  const capture = shouldCaptureSentryMessage(context)
  if (shouldLogToConsole(capture)) {
    logger.warn('Valkey inflight saturation retry', {
      event: 'valkey_inflight_saturation',
      ...consoleContext(
        {
          client: context.client,
          command: context.command,
          attempt: context.attempt,
        },
        context,
      ),
    })
  }
  Sentry.addBreadcrumb({
    category: 'valkey',
    message: 'inflight saturation retry',
    level: 'warning',
    data: context,
  })
  if (capture) {
    Sentry.captureMessage('valkey_inflight_saturation', {
      level: 'warning',
      tags: {
        reason: 'valkey_inflight_saturation',
        client: context.client,
        command: context.command,
      },
      extra: { attempt: context.attempt },
    })
  }
}

function shouldCaptureSentryMessage(context: ValkeySaturationContext): boolean {
  const throttleKey = `${context.client}:${context.command}`
  const now = Date.now()
  const lastReportedAt = lastSentryReportByClientCommand.get(throttleKey)

  if (lastReportedAt !== undefined && now - lastReportedAt < sentryThrottleMs) return false

  lastSentryReportByClientCommand.set(throttleKey, now)
  return true
}
