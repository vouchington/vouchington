import { configureTestPostgresSessions } from '@vouchington/postgres-testing/shared-db-scope-guard'
import {
  sharedDbScopeGuard,
  VOUCHA_TEST_POSTGRES_SESSION_OPTIONS,
} from './vitest-shared-db-scope-guard.mts'

configureTestPostgresSessions(process.env, VOUCHA_TEST_POSTGRES_SESSION_OPTIONS)

if (process.versions.bun && !('__vitest_worker__' in globalThis)) {
  // Bun has no Vitest file runner. A preload's afterAll runs only once per shared worker,
  // so a deferred check there would blame the last file. Report outside the caller's catch
  // while Bun still owns the current file, including during collection and teardown.
  const schedule = queueMicrotask
  sharedDbScopeGuard.installObserver(event => {
    try {
      sharedDbScopeGuard.rejectUnscopedCall(event)
    } catch (err) {
      schedule(() => {
        throw err
      })
      throw err
    }
  })
} else {
  sharedDbScopeGuard.installObserver()
}
