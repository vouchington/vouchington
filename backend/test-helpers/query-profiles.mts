import { AsyncLocalStorage } from 'node:async_hooks'
import { createQueryProfiles } from '@vouchington/postgres/query-telemetry'
import { detachedBackgroundWork } from '@modules/utils/detached-background-work'

/** The single test-side profiles instance; production code never profiles requests or workers. */
export const {
  observe: record,
  createRequestQueryProfile,
  runIndependentWorker,
} = createQueryProfiles({
  registryKey: Symbol.for('voucha.test.queryProfiles'),
  isDetached: detachedBackgroundWork.isDetached,
})

export type {
  RequestQueryProfile,
  RequestQuerySummary,
  RepeatedAnnotation,
  WorkerQueryProfile,
} from '@vouchington/postgres/query-telemetry'

// Share the attempt scope across vi.resetModules(), just like the profile registry.
type Observation = Parameters<typeof record>[0]
const key = Symbol.for('voucha.test.serializableAttempt')
const registry = globalThis as typeof globalThis & { [key]?: AsyncLocalStorage<Observation[]> }
registry[key] ??= new AsyncLocalStorage<Observation[]>()
const attempts = registry[key]

export function observeQueryProfile(input: Observation): void {
  const attempt = attempts.getStore()
  if (attempt) attempt.push(input)
  else record(input)
}

type Retry =
  typeof import('../modules/utils/serialization-conflict.mts').retrySerializableTransaction

/** The real helper decides whether to retry. A new callback invocation supersedes the last one. */
export function profileSerializableRetries(retry: Retry): Retry {
  return async <T,>(work: () => Promise<T>) => {
    let queries: Observation[] = []
    try {
      return await retry(() => {
        queries = []
        return attempts.run(queries, work)
      })
    } finally {
      for (const query of queries) observeQueryProfile(query)
    }
  }
}
