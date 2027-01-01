import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createDeferred,
  loadSubject,
  restoreSignalListeners,
  snapshotSignalListeners,
} from '@voucha/test-helpers/data-stores/graceful-shutdown/index.fixtures'

describe('signal traffic drain', () => {
  let signalListenersBefore: ReturnType<typeof snapshotSignalListeners>
  const originalNodeEnv = process.env.NODE_ENV

  beforeEach(() => {
    vi.resetModules()
    signalListenersBefore = snapshotSignalListeners()
    process.env.NODE_ENV = 'production'
    vi.spyOn(process, 'exit').mockReturnValue(undefined as never)
  })

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv
    restoreSignalListeners(signalListenersBefore)
    vi.restoreAllMocks()
  })

  async function loadWithPendingDrain() {
    const subject = await loadSubject()
    const drain = createDeferred<void>()
    const closed = createDeferred<void>()
    const shutdownCallback = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    subject.addGracefulShutdownCallback(shutdownCallback)
    subject.onGracefulShutdownPSQL.mockImplementation(() => {
      closed.resolve()
      return Promise.resolve()
    })
    subject.setGracefulShutdownTrafficDrain(() => drain.promise)
    const listener = process
      .listeners('SIGTERM')
      .find(candidate => !signalListenersBefore.sigterm.includes(candidate))!
    return { closed, drain, shutdownCallback, signal: () => listener('SIGTERM') }
  }

  it('starts no shutdown phase until the drain finishes', async () => {
    const { closed, drain, shutdownCallback, signal } = await loadWithPendingDrain()

    signal()
    // Shutdown callbacks start in a microtask, so let those run while the drain is still pending.
    await new Promise(resolve => {
      setImmediate(resolve)
    })
    expect(shutdownCallback).not.toHaveBeenCalled()
    drain.resolve()
    await closed.promise

    expect(shutdownCallback).toHaveBeenCalledOnce()
  })

  it('skips the rest of the drain on a second signal', async () => {
    const { closed, shutdownCallback, signal } = await loadWithPendingDrain()

    signal()
    signal()
    await closed.promise

    expect(shutdownCallback).toHaveBeenCalledOnce()
  })
})
