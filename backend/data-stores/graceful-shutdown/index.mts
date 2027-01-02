import { gracefulShutdownPeriodSeconds } from '@voucha/config'
import onError, { flushSentry } from '@modules/on-error'
import { logger, type LogFields } from '@ts-shared/utils/logger'
import { reportShutdownError } from './report-shutdown-error.mts'
import {
  createGracefulShutdown,
  createShutdownRegistry,
  shutdownForOneOffCommand,
} from '@vouchington/server-utils/graceful-shutdown'

const gracePeriodMs = gracefulShutdownPeriodSeconds * 1000

// server-utils passes a message and, for a failure, a plain object of fields.
function log(message: unknown, fields?: unknown) {
  if (process.env.NODE_ENV === 'test') return
  logger.info(String(message), { event: 'graceful_shutdown', ...(fields as LogFields) })
}

function logError(message: unknown, fields?: unknown) {
  logger.error(String(message), { event: 'graceful_shutdown_failed', ...(fields as LogFields) })
}

// Registered by @data-stores/psql and @data-stores/valkey at their own module load time (mirrors
// the addGracefulShutdownCallback self-registration pattern used elsewhere, e.g.
// @data-stores/analytics's graceful-shutdown.mts). This package must not import those data stores
// directly — doing so previously created a workspace dependency cycle
// (graceful-shutdown -> psql/valkey -> ... -> analytics -> graceful-shutdown).
const dataStores = createShutdownRegistry({ log })

export async function gracefulShutdown(): Promise<void> {
  const errors = await dataStores.close()
  for (const error of errors) reportShutdownError(error)
}

const runner = createGracefulShutdown({
  gracePeriodMs,
  onError: reportShutdownError,
  closeResources: gracefulShutdown,
  flush: () => flushSentry(2000),
  log,
  logError,
  // Skipped under test so Vitest forks never schedule a process.exit fallback.
  forceExit: process.env.NODE_ENV !== 'test',
})

export const addGracefulShutdownCallback = runner.addCallback
export const addGracefulShutdownDrainCallback = runner.addDrainCallback
export const onGracefulShutdown = runner.shutdown

export function registerGracefulShutdownValkey(shutdown: () => Promise<void>): void {
  dataStores.register('Valkey', shutdown)
}

export function registerGracefulShutdownPSQL(shutdown: () => Promise<void>): void {
  dataStores.register('PostgreSQL', shutdown)
}

let trafficDrain: (() => Promise<void>) | undefined

/**
 * Runs `drain` on SIGTERM/SIGINT before any shutdown phase, while every resource still works. The
 * force-exit timer starts after it, so the drain and the grace period together must fit the ECS
 * stop timeout.
 */
export function setGracefulShutdownTrafficDrain(drain: () => Promise<void>): void {
  trafficDrain = drain
}

async function shutdownOnSignal(signal: string): Promise<void> {
  const drain = trafficDrain
  // A second signal skips the drain.
  trafficDrain = undefined
  try {
    await drain?.()
  } finally {
    await runner.shutdown(signal)
  }
}

const SIGNAL_LISTENERS_REGISTERED = Symbol.for('voucha.graceful-shutdown.signal-listeners')
const globalRef = globalThis as Record<symbol, boolean>
// Guard against re-registration under `vi.resetModules()` so tests don't accumulate
// listeners past Node's defaultMaxListeners. Tests must invoke `onGracefulShutdown()`
// directly — emitting real SIGTERM/SIGINT would hit the first-imported closure, whose
// callback arrays diverge from later re-imports.
//
// Skipped entirely under NODE_ENV === 'test': registering a SIGTERM/SIGINT listener here
// removes Node's default terminate-on-signal behavior, so every backend Vitest fork ignored
// Vitest's own SIGTERM at pool-teardown time and was force-killed with SIGKILL ~500ms later
// (Vitest's SIGKILL_TIMEOUT) — destroying whatever stderr was buffered at the time.
if (process.env.NODE_ENV !== 'test' && !globalRef[SIGNAL_LISTENERS_REGISTERED]) {
  globalRef[SIGNAL_LISTENERS_REGISTERED] = true
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      shutdownOnSignal(signal).catch(onError)
    })
  }
}

// One-off commands that own their pools (benchmarks, fixture preparation) close those instead of
// whatever the data-store modules registered.
export function shutdownDataStoresForOneOffCommand(
  overrides: {
    onGracefulShutdownValkey?: () => Promise<void>
    onGracefulShutdownPSQL?: () => Promise<void>
  } = {},
): Promise<void> {
  const shutdowns = {
    ...(overrides.onGracefulShutdownValkey && { Valkey: overrides.onGracefulShutdownValkey }),
    ...(overrides.onGracefulShutdownPSQL && { PostgreSQL: overrides.onGracefulShutdownPSQL }),
  }
  return shutdownForOneOffCommand({
    gracePeriodMs,
    logError,
    close: () => dataStores.close({ shutdowns, log: () => {} }),
  })
}
