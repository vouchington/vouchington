import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { flushTestAnalytics } from './data-stores/analytics/flush.mts'
import { readAnalyticsRows } from './data-stores/analytics/queries.mts'

const ANALYTICS_ENV_NAMES = ['ANALYTICS_BACKEND', 'ANALYTICS_LOCAL_DIR'] as const

/**
 * Points analytics at a throwaway local directory so a test can read back what it emitted.
 * Returns the function that restores the environment and removes the directory.
 *
 * `emit` resolves the directory from the environment on every call, so the stop function restores
 * the environment first: nothing can buffer a record for this directory after that, and the flush
 * that follows drains every record already buffered and drops this directory's writer. Flushing
 * first and restoring later left a window where a late emit buffered a record whose background
 * `mkdir` and `appendFile` ran against the directory while `rm` was removing it (ENOTEMPTY).
 */
export async function startLocalAnalyticsForTest(prefix: string): Promise<() => Promise<void>> {
  const originals = ANALYTICS_ENV_NAMES.map(name => process.env[name])
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), prefix))
  process.env.ANALYTICS_BACKEND = 'local'
  process.env.ANALYTICS_LOCAL_DIR = directory
  return async () => {
    ANALYTICS_ENV_NAMES.forEach((name, index) => {
      const original = originals[index]
      if (original === undefined) Reflect.deleteProperty(process.env, name)
      else process.env[name] = original
    })
    await flushTestAnalytics()
    await fs.promises.rm(directory, { recursive: true, force: true })
  }
}

/**
 * API usage for one user, ordered by status code.
 */
export async function readApiUsageRows(userId: string) {
  await flushTestAnalytics()
  const rows = await readAnalyticsRows('api_usage', { user_id: userId })
  return rows.toSorted((a, b) => Number(a.status_code) - Number(b.status_code))
}

/**
 * The `api_usage` rows of anonymous REST traffic, which has no user to filter on. A caller that
 * counts its own rows should start from a fresh analytics directory.
 */
export async function readAnonymousApiUsageRows() {
  await flushTestAnalytics()
  const rows = await readAnalyticsRows('api_usage', { surface: 'rest_anonymous' })
  return rows.toSorted((a, b) => Number(a.status_code) - Number(b.status_code))
}
