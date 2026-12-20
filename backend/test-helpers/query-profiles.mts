import { AsyncLocalStorage } from 'node:async_hooks'
import { createQueryProfiles, type QueryProfiles } from '@vouchington/postgres/query-telemetry'
import { detachedBackgroundWork } from '@modules/utils/detached-background-work'

/** The single test-side profiles instance; production code never profiles requests or workers. */
const profiles = createQueryProfiles({
  registryKey: Symbol.for('voucha.test.queryProfiles'),
  isDetached: detachedBackgroundWork.isDetached,
})

// The timing hook and the test server can straddle vi.resetModules().
const key = Symbol.for('voucha.test.budgetAnnotations')
const shared = globalThis as typeof globalThis & { [key]?: AsyncLocalStorage<string[]> }
shared[key] ??= new AsyncLocalStorage<string[]>()
export const budgetAnnotations = shared[key]

export const observeQueryProfile: QueryProfiles['observe'] = input => {
  profiles.observe(input)
  budgetAnnotations.getStore()?.push(input.annotation ?? '<unannotated>')
}

export const { createRequestQueryProfile } = profiles
export const runIndependentWorker: QueryProfiles['runIndependentWorker'] = (
  identity,
  handler,
  onOwned,
) => budgetAnnotations.exit(() => profiles.runIndependentWorker(identity, handler, onOwned))

export type {
  RequestQueryProfile,
  RequestQuerySummary,
  RepeatedAnnotation,
  WorkerQueryProfile,
} from '@vouchington/postgres/query-telemetry'
