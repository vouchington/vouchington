import { vi } from 'vitest'
import { gracefulShutdownPeriodSeconds } from '@voucha/config'

/**
 * Capture only the force-exit timer instead of installing process-wide fake timers: the fork's
 * live GlideMQ worker schedules its wakes with `setTimeout`, and faking or clearing them strands
 * an in-flight background job. Every other timer still reaches the real `setTimeout`.
 */
export function captureForceExitTimer() {
  const realSetTimeout = globalThis.setTimeout
  const unref = vi.fn<() => void>()
  let fire: () => void = () => {
    throw new Error('The force-exit timer was never scheduled')
  }
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
    callback: () => void,
    delay?: number,
    ...args: unknown[]
  ) => {
    if (delay !== gracefulShutdownPeriodSeconds * 1000) {
      return Reflect.apply(realSetTimeout, globalThis, [callback, delay, ...args])
    }
    fire = callback
    return { unref }
  }) as unknown as typeof setTimeout)
  return { unref, fire: () => fire() }
}

export function createDeferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })
  return { promise, resolve }
}

export async function loadSubject() {
  const onGracefulShutdownValkey = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
  const onGracefulShutdownPSQL = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)

  const mod = await import('@data-stores/graceful-shutdown')
  mod.registerGracefulShutdownValkey(onGracefulShutdownValkey)
  mod.registerGracefulShutdownPSQL(onGracefulShutdownPSQL)

  return { ...mod, onGracefulShutdownValkey, onGracefulShutdownPSQL }
}

export const SIGNAL_LISTENERS_REGISTERED = Symbol.for('voucha.graceful-shutdown.signal-listeners')

// The two production-mode tests must set NODE_ENV before loadSubject()
// to exercise the force-exit timer, but index.mts gates its real SIGTERM/SIGINT registration on
// that same env var — so loading it there also attaches real process-level listeners for the rest
// of this fork's life (vi.resetModules() re-runs the module's top level, but does not undo prior
// side effects). Left uncleaned, this would silently re-enable the SIGKILL-on-teardown hijack the
// gate in index.mts exists to remove, for whichever fork happens to run this file. Snapshot before
// and remove only what loadSubject() added, so other listeners already on the process are untouched.
export function snapshotSignalListeners() {
  return {
    sigterm: process.listeners('SIGTERM'),
    sigint: process.listeners('SIGINT'),
  }
}

export function restoreSignalListeners(before: ReturnType<typeof snapshotSignalListeners>) {
  // index.mts's registration guard is a truthy check, so `false` resets it exactly like the
  // unregistered/never-imported state — no `delete`, per the no-delete-property policy.
  ;(globalThis as Record<symbol, boolean>)[SIGNAL_LISTENERS_REGISTERED] = false
  for (const listener of process.listeners('SIGTERM')) {
    if (!before.sigterm.includes(listener)) {
      process.removeListener('SIGTERM', listener)
    }
  }
  for (const listener of process.listeners('SIGINT')) {
    if (!before.sigint.includes(listener)) {
      process.removeListener('SIGINT', listener)
    }
  }
}
