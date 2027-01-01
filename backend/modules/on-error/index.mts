import Sentry from './sentry.mts'
import { isExpectedCrawlerOperationalError } from './expected-crawler-operational-error.mts'
import { shouldLogToConsole } from './should-log-to-console.mts'
import { projectConsoleError } from './console-format.mts'
import { logger, useFullConsoleOutput } from '@ts-shared/utils/logger'
import {
  getOptionalRequestClientInfo,
  getOptionalRequestOrigin,
} from '@modules/request-client-info'
export { recordClassifierRunAlarm } from './classifier-run-alarm.mts'
export { recordCopyrightReviewTargetBreach } from './copyright-review-target-breach.mts'
export { recordModelProviderAlarm } from './model-provider-alarm.mts'
export { recordOffAllowlistEgress } from './egress-guardrail.mts'
export { recordOpenAiFlexFallback } from './openai-flex-fallback.mts'
export type { OpenAiFlexFallbackContext } from './openai-flex-fallback.mts'
export { recordSpendCapBreach } from './spend-cap-breach.mts'
export { recordScheduledJobConfigMissing } from './scheduled-job-config-missing.mts'
export { recordSqsConsumerConfigMissing } from './sqs-consumer-config-missing.mts'
export { recordStripeSubscriptionLeftBilling } from './stripe-subscription-left-billing.mts'
export { recordValkeySaturation } from './valkey-saturation.mts'

const messageIgnores = ['placeholder error ignore message']

const messageIgnoresRegex = new RegExp(messageIgnores.join('|'), 'i')

const errorCodesToIgnore: Record<string, boolean> = {
  ECONNRESET: true,
  EPIPE: true,
}

interface ExtendedError extends Error {
  code?: string
  status?: number
  statusCode?: number
  tags?: Record<string, string | number | boolean> | null
  extra?: Record<string, unknown> | null
}

// Sentry SDK v11 instruments fetch and http natively and ignores OpenTelemetry's suppressTracing
// context key, so a request whose URL carries a credential must be suppressed in Sentry as well.
export const suppressSentryTracing = Sentry.suppressTracing

/**
 * Flush pending Sentry events. Call before process.exit() to avoid dropping errors
 * that were just captured (e.g. in an uncaughtException handler).
 */
export async function flushSentry(timeoutMs = 2000): Promise<void> {
  await Sentry.flush(timeoutMs)
}

export default function onError(err: Error) {
  reportError(err, shouldLogToConsole())
}

/** Fatal failures always have one console record, even when ordinary reporting filters them. */
export function onFatalError(err: Error): void {
  logger.error('Fatal error', { event: 'fatal_error', err: consoleErrorValue(err) })
  reportError(err, false)
}

function reportError(err: Error, logToConsole: boolean): void {
  if (!err) return
  if (!(err instanceof Error)) {
    throw new Error(
      `onError expects an Error instance, received: ${typeof err} with value: ${String(err)}`,
    )
  }
  if (messageIgnoresRegex.test(err.message)) return
  const extendedErr = err as ExtendedError
  if (extendedErr.code && errorCodesToIgnore[extendedErr.code]) return
  if (isExpectedCrawlerOperationalError(err)) return

  const status = extendedErr.status || extendedErr.statusCode || 500
  if (status < 500) return // ignore 4xxs

  // Check if error should be suppressed from logging (test errors, expected scenarios)
  if (extendedErr.tags && extendedErr.tags.suppressLogging === true) return

  const requestTags = getRequestContextTags()
  const clientInfo = getOptionalRequestClientInfo()
  const clientExtra = clientInfo
    ? { client_device_id: clientInfo.deviceId, client_ip_address: clientInfo.ipAddress }
    : undefined
  if (logToConsole) {
    logger.error('Error reported', {
      event: 'error_reported',
      err: consoleErrorValue(err),
      ...requestTags,
    })
  }

  Sentry.captureException(err, {
    ...((requestTags || extendedErr.tags) && { tags: { ...requestTags, ...extendedErr.tags } }),
    ...((clientExtra || extendedErr.extra) && { extra: { ...clientExtra, ...extendedErr.extra } }),
  })
}

function consoleErrorValue(err: Error) {
  return useFullConsoleOutput() ? err : projectConsoleError(err)
}

// The request's origin always accompanies its client information, so a request without an origin
// has neither.
function getRequestContextTags(): Record<string, string> | undefined {
  const origin = getOptionalRequestOrigin()
  if (!origin) return undefined
  const clientInfo = getOptionalRequestClientInfo()
  return {
    request_interface: origin.interface,
    request_credential: origin.credential,
    ...(origin.oauthClientId ? { oauth_client_id: origin.oauthClientId } : {}),
    ...(clientInfo
      ? {
          client: clientInfo.client,
          client_platform: clientInfo.platform,
          client_app_version: clientInfo.appVersion,
          ...(clientInfo.sdkVersion ? { client_sdk_version: clientInfo.sdkVersion } : {}),
          ...(clientInfo.requestId ? { request_id: clientInfo.requestId } : {}),
        }
      : {}),
  }
}
