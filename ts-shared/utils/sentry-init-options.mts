// The /browser entry builds the same options without the root export's Node-only coded-error
// classes, which keeps `http-errors` out of the client bundle.
import {
  initBrowserSentry,
  type CreateSentryInitOptionsInput,
  type SentryInitOptions,
} from '@vouchington/sentry/browser'
import {
  getSentryCiDsn,
  getSentryDsnConfig,
  resolveSentryEnablement,
  warnSentryConfigurationInvalidOnce,
} from './sentry-deployment-gate.mts'
import { SENTRY_SCRUB_OPTIONS } from './sentry-scrub-options.mts'

type VouchaSentryInitInput = Omit<
  CreateSentryInitOptionsInput,
  'enabledEnvironments' | 'onMisconfigured' | 'scrub'
>

// Every Sentry init site injects the same product policy: the fail-closed deployed-environment
// gate, a strictly validated DSN, and the Vouchington credential and URL scrubbing options.
export function createVouchaSentryInitOptions(
  input: VouchaSentryInitInput,
): SentryInitOptions & { transportOptions?: { headers: Record<string, string> } } {
  const deployed = resolveSentryEnablement({ environment: input.environment })
  const ciDsn = getSentryCiDsn(input.dsn, input.environment)
  const environment = ciDsn ? 'ci' : deployed.environment
  // Each site calls its own SDK's init with the returned options, so this init is a no-op.
  const options = initBrowserSentry(
    { init: () => undefined },
    {
      ...input,
      dsn: ciDsn ?? getSentryDsnConfig(input.dsn)?.dsn,
      environment,
      enabledEnvironments: environment && (ciDsn || deployed.enabled) ? [environment] : [],
      ...(ciDsn && { tracesSampleRate: 0 }),
      scrub: SENTRY_SCRUB_OPTIONS,
      onMisconfigured: warnSentryConfigurationInvalidOnce,
    },
  )
  return {
    ...options,
    // Sentry Local requires an envelope content type. The Node SDK omits it by default.
    ...(ciDsn && {
      transportOptions: { headers: { 'Content-Type': 'application/x-sentry-envelope' } },
    }),
  }
}
