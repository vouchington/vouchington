#!/usr/bin/env node
import { hackerNewsVisibilityConfig } from '@services/urls/hacker-news-visibility-config'
import { getTurnstileSecretKey, isTurnstileTestSecretKey } from '@services/captcha/secret-keys'
import app from './index.mts'
import {
  shouldRejectSkipCaptchaVerification,
  shouldRejectTurnstileTestSecret,
} from './boot-guards.mts'
import dashboardApp from './glidemq-dashboard.mts'
import http from 'node:http'
import onError, { flushSentry, onFatalError } from '@modules/on-error'
import { enableApiEgressGuardrail } from '@modules/utils'
import { validateRuntimeImageOrigin } from '@modules/utils/image-origin'
import { apiEgressProxyTransport } from '@modules/api-egress-proxy'
import { isApiEgressProxyEnabled } from '@services/api-egress-proxy'
import { createWorkerSecretValidator, isAdminDashboardRequest } from './dashboard-auth.mts'
import { createOriginGuardedListener } from '@voucha/api/app'
import { setGracefulShutdownTrafficDrain } from '@data-stores/graceful-shutdown'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { drainApiTraffic, registerProductionApiShutdownCallbacks } from './shutdown.mts'
import { exitAfterErrorReporting, startApiServer } from './startup.mts'

function exitWithFailure() {
  /* v8 ignore next 2 -- process-exit scheduling is exercised by production bootstrap failure paths. */
  process.exitCode = 1
  setTimeout(() => process.exit(1), 0).unref()
}

validateRuntimeImageOrigin()
// Enables the API egress guardrail (warn-mode) for this process only — never the worker, which
// legitimately egresses to arbitrary IPv4-only hosts. See @modules/utils/http.mts.
/* v8 ignore next -- production bootstrap side effect; this module runs only in the real API process (serve.test.mts reads it as source text rather than importing it). */
enableApiEgressGuardrail()

/* v8 ignore next -- production bootstrap side effect; this module runs only in the real API process and is never imported by unit tests. */
apiEgressProxyTransport.setRoutingResolver(isApiEgressProxyEnabled)

// On a deployed environment (staging or production), the Turnstile secret must be a real key —
// never any of Cloudflare's public test secrets (always-pass, always-fail, token-already-spent).
// Dev/test fall back to the always-pass test secret automatically (see @services/captcha).
if (shouldRejectTurnstileTestSecret(getTurnstileSecretKey(), isTurnstileTestSecretKey)) {
  /* v8 ignore next 4 -- fatal deployed-only bootstrap guard exits the process. */
  console.error(
    'FATAL: CLOUDFLARE_TURNSTILE_SECRET_KEY is unset, blank, or a public Cloudflare test secret on a deployed environment. Set a real Cloudflare Turnstile secret key.',
  )
  exitWithFailure()
}

// SKIP_CAPTCHA_VERIFICATION disables Turnstile verification for tests/integration. It must never
// be set on a deployed environment, where it would let bots bypass CAPTCHA on every protected
// endpoint.
/* v8 ignore next 5 -- fatal deployed-only bootstrap guard exits the process. */
if (shouldRejectSkipCaptchaVerification()) {
  console.error(
    'FATAL: SKIP_CAPTCHA_VERIFICATION must not be set on a deployed environment. Unset it to enforce Turnstile verification.',
  )
  exitWithFailure()
}

const PORT = Number(process.env.PORT) || 3000
const DASHBOARD_PREFIX = '/admin/mq-dashboard'
const isWorkerSecretValid = createWorkerSecretValidator()

const apiCallback = createOriginGuardedListener(app.callback())

async function handleApiRequest(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = req.url ?? '/'
  const pathname = url.split('?')[0]
  if (pathname === DASHBOARD_PREFIX || pathname.startsWith(`${DASHBOARD_PREFIX}/`)) {
    if (!isWorkerSecretValid(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'Forbidden' }))
      return
    }
    let isAdmin = false
    try {
      isAdmin = await isAdminDashboardRequest(req)
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)))
    }
    if (!isAdmin) {
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ message: 'Unauthorized' }))
      return
    }
    req.url = (pathname.slice(DASHBOARD_PREFIX.length) || '/') + url.slice(pathname.length)
    dashboardApp(req, res)
    return
  }
  // oxlint-disable-next-line typescript/no-floating-promises -- Node discards RequestListener returns; the existing unhandledRejection handler reports escaped failures.
  apiCallback(req, res)
}

// keepAliveTimeout must exceed the load balancer's idle timeout, or the server can close a
// connection while the load balancer is sending a request on it, which returns a 502
// (docs/development/runtime-timeouts.md). requestTimeout bounds only receipt of the request, and
// headersTimeout does not run while a kept-alive connection is idle, so neither cuts long-lived SSE
// responses or idle reuse. `timeout` (server.timeout, the legacy socket-inactivity timeout) stays
// disabled: a positive value would cut sparse-write SSE streams (data-request, imports) mid-flight.
/* v8 ignore next 4 -- constructing the real listener is exercised only by process startup, not unit tests. */
const server = http.createServer(
  { requestTimeout: 300_000, headersTimeout: 60_000, keepAliveTimeout: 65_000 },
  handleApiRequest,
)

registerProductionApiShutdownCallbacks(server, { log: message => console.log(message) })
// Only a deployed task has a replacement for its clients to move to.
if (isDeployedEnvironment()) {
  setGracefulShutdownTrafficDrain(() =>
    drainApiTraffic(server, { log: message => console.log(message) }),
  )
}

// Catch errors that escape route/middleware handlers so they still reach Sentry
// (e.g. errors thrown in unawaited async work or timer callbacks).
process.on('uncaughtException', err => {
  onFatalError(err instanceof Error ? err : new Error(String(err)))
  // Flush pending Sentry events before exiting; bounded to avoid hanging.
  /* v8 ignore next -- fatal process handler exits after Sentry flush. */
  exitAfterErrorReporting(() => flushSentry(2000), exitWithFailure)
})
process.on('unhandledRejection', reason => {
  onError(reason instanceof Error ? reason : new Error(String(reason)))
})

/* v8 ignore start -- production bootstrap adapters; startApiServer has direct callback coverage. */
await startApiServer(server, PORT, {
  exitWithFailure,
  waitForVisibilityConfig: () => hackerNewsVisibilityConfig.waitForInitialization(),
  flushErrorReporting: () => flushSentry(2000),
  logListening: listeningPort =>
    console.log('API Server: serving at http://localhost:%s', listeningPort),
  reportFatalError: onFatalError,
})
/* v8 ignore stop */
