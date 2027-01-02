import {
  type addGracefulShutdownCallback,
  type addGracefulShutdownDrainCallback,
  addGracefulShutdownCallback as defaultAddGracefulShutdownCallback,
  addGracefulShutdownDrainCallback as defaultAddGracefulShutdownDrainCallback,
  setGracefulShutdownTrafficDrain as defaultSetGracefulShutdownTrafficDrain,
  type setGracefulShutdownTrafficDrain,
} from '@data-stores/graceful-shutdown'
import {
  type beginNativeAddonShutdown,
  type waitForNativeAddonWorkToDrain,
  beginNativeAddonShutdown as defaultBeginNativeAddonShutdown,
  waitForNativeAddonWorkToDrain as defaultWaitForNativeAddonWorkToDrain,
} from '@jongleberry/vurst-runtime'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import { logger } from '@ts-shared/utils/logger'
import { apiTrafficDrainSeconds } from '@voucha/config'
import type http from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

// How long requests already in flight may run once the server stops accepting connections. It must
// leave time for the drain and close phases inside the graceful shutdown period.
const GRACEFUL_TERMINATION_TIMEOUT_MS = 5_000

// How long to keep serving after SIGTERM, because the web service's proxy can still route to this
// task. Staging logs showed failed calls for up to 29 s after the signal.
const TRAFFIC_DRAIN_MS = apiTrafficDrainSeconds * 1000

type ApiShutdownDeps = {
  addShutdownCallback: typeof addGracefulShutdownCallback
  addDrainCallback: typeof addGracefulShutdownDrainCallback
  terminate: () => Promise<void>
  beginNativeShutdown: typeof beginNativeAddonShutdown
  waitForNativeDrain: typeof waitForNativeAddonWorkToDrain
  log: (message: string) => void
}

type ApiShutdownBootstrapDeps = Partial<Omit<ApiShutdownDeps, 'terminate'>> & {
  deployed?: boolean
  setTrafficDrain?: typeof setGracefulShutdownTrafficDrain
}

function registerApiShutdownCallbacks({
  addShutdownCallback,
  addDrainCallback,
  terminate,
  beginNativeShutdown,
  waitForNativeDrain,
  log,
}: ApiShutdownDeps): void {
  addShutdownCallback(async () => {
    log('API Server: shutting down...')
    await terminate()
    log('API Server: closed.')
  })

  addDrainCallback(async () => {
    log('API Server: draining native addon work...')
    beginNativeShutdown()
    await waitForNativeDrain()
    log('API Server: native addon work drained.')
  })
}

/**
 * Keeps answering requests while clients move to the replacement task, and closes each connection
 * after its response so that a pooled connection does not stay on this task. Event streams are the
 * exception: `startSSE` sets its own `Connection: keep-alive`.
 */
export async function drainApiTraffic(
  server: http.Server,
  { durationMs = TRAFFIC_DRAIN_MS, log }: { durationMs?: number; log: (message: string) => void },
): Promise<void> {
  log('API Server: draining traffic...')
  server.prependListener('request', (_req, res) => {
    res.setHeader('Connection', 'close')
  })
  await delay(durationMs)
}

/**
 * Stops accepting new connections, closes already-idle keep-alive sockets immediately, then
 * force-closes any sockets still open (mid-request) after a grace period. Replaces
 * `http-terminator`: unlike that package, this does not inject a `Connection: close` header
 * into in-flight responses, so a request that finishes during the grace period may leave its
 * now-idle keep-alive socket open until the forced close fires below — an accepted
 * simplification of http-terminator's manual socket tracking.
 */
function terminateHttpServer(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      server.closeAllConnections()
    }, GRACEFUL_TERMINATION_TIMEOUT_MS)
    timer.unref()

    server.close(error => {
      clearTimeout(timer)
      if (error) {
        reject(error)
      } else {
        resolve()
      }
    })

    server.closeIdleConnections()
  })
}

export function registerProductionApiShutdownCallbacks(
  server: http.Server,
  {
    addShutdownCallback = defaultAddGracefulShutdownCallback,
    addDrainCallback = defaultAddGracefulShutdownDrainCallback,
    beginNativeShutdown = defaultBeginNativeAddonShutdown,
    waitForNativeDrain = defaultWaitForNativeAddonWorkToDrain,
    log = message => logger.info(message),
    deployed = isDeployedEnvironment(),
    setTrafficDrain = defaultSetGracefulShutdownTrafficDrain,
  }: ApiShutdownBootstrapDeps = {},
): void {
  registerApiShutdownCallbacks({
    addShutdownCallback,
    addDrainCallback,
    terminate: () => terminateHttpServer(server),
    beginNativeShutdown,
    waitForNativeDrain,
    log,
  })
  // Only a deployed task has a replacement for its clients to move to.
  if (deployed) setTrafficDrain(() => drainApiTraffic(server, { log }))
}
