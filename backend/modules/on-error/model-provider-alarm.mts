import Sentry from './sentry.mts'
import { logger } from '@ts-shared/utils/logger'
import { shouldLogToConsole } from './should-log-to-console.mts'
import { consoleContext } from './console-format.mts'

const throttleMs = 60 * 60 * 1000
const lastReportedAt = new Map<string, number>()

/**
 * Provider failures worth investigating across services:
 * - `client-unavailable`: a credential is missing or unavailable. Token acquisition may succeed on retry.
 * - `credit-balance-too-low`: Anthropic's included credits ran out. Switch to OpenAI through
 *   `ai-model-routing`. For versioned agents set the override to openai/luna.
 * - `provider-rejected`: the provider rejected authentication or denied permission.
 */
export type ModelProviderAlarmContext = {
  kind: 'client-unavailable' | 'credit-balance-too-low' | 'provider-rejected'
  /** The service (ledger agent slug) whose call failed. */
  service: string
  provider: 'anthropic' | 'openai' | 'gemini'
  status?: number | undefined
}

/**
 * Record a provider alarm. One fixed message and a per-kind, per-provider
 * fingerprint group every failing service into one Sentry issue; the service and status stay in
 * `extra`. Reporting is throttled to once per hour per kind and provider, so repeated failures
 * across services do not flood Sentry. Never carries a key, a prompt or a provider
 * message.
 */
export function recordModelProviderAlarm(context: ModelProviderAlarmContext): void {
  const { kind, provider, service, status } = context
  const capture = shouldCapture(`${kind}:${provider}`)
  if (shouldLogToConsole(capture)) {
    logger.warn('Model provider alarm', {
      event: 'model_provider_alarm',
      ...consoleContext({ kind, provider, service, status }, context),
    })
  }
  if (!capture) return
  Sentry.captureMessage('model_provider_alarm', {
    level: 'error',
    fingerprint: ['model_provider_alarm', kind, provider],
    tags: { reason: 'model_provider_alarm', alarm_kind: kind, provider },
    extra: { service, status },
  })
}

function shouldCapture(key: string): boolean {
  const now = Date.now()
  const last = lastReportedAt.get(key)
  if (last !== undefined && now - last < throttleMs) return false
  lastReportedAt.set(key, now)
  return true
}
