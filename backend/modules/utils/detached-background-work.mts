import { AsyncLocalStorage } from 'node:async_hooks'

// The cache and the test profiler can be loaded through separate module graphs.
const DETACHED_BACKGROUND_WORK_KEY = Symbol.for('voucha.detachedBackgroundWork')
const storageGlobal = globalThis as typeof globalThis & {
  [DETACHED_BACKGROUND_WORK_KEY]?: AsyncLocalStorage<true>
}
storageGlobal[DETACHED_BACKGROUND_WORK_KEY] ??= new AsyncLocalStorage<true>()
const detachedBackgroundWorkStorage = storageGlobal[DETACHED_BACKGROUND_WORK_KEY]

/** Mark background work without replacing any request, trace, or error-reporting context. */
function runDetachedBackgroundWork<Result>(work: () => Result): Result {
  return detachedBackgroundWorkStorage.run(true, work)
}

function isDetachedBackgroundWork(): boolean {
  return detachedBackgroundWorkStorage.getStore() === true
}

export const detachedBackgroundWork = {
  run: runDetachedBackgroundWork,
  isDetached: isDetachedBackgroundWork,
}
