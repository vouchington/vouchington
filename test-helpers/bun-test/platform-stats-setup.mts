import { platformStatsCacheUrls } from '../vitest.platform-stats-cache-container.mts'

type Cache = { url: string; close(): void }

// The coordinator owns stores and emulators. Each file receives a fresh cache, even if
// the previous file in its worker completed successfully.
export async function runPlatformStats(
  files: string[],
  workers: number,
  stores: { setup(): Promise<void>; teardown(): Promise<void> },
  startEmulators: () => Promise<() => Promise<void>>,
  createCache: () => Promise<Cache>,
  run: (file: string, env: NodeJS.ProcessEnv) => Promise<number>,
) {
  const errors: unknown[] = []
  let status = 0
  let next = 0
  let stopped = false
  const interrupt = () => {
    stopped = true
    status = 1
  }
  async function worker() {
    while (!stopped && next < files.length) {
      const file = files[next++]!
      let cache: Cache | undefined
      try {
        cache = await createCache()
        if (stopped) return
        const result = await run(file, {
          ...process.env,
          ...platformStatsCacheUrls(cache.url),
          BUN_TEST_PROJECT_ALIASES: '[]',
        })
        if (result) status = result
      } catch (err) {
        errors.push(err)
        stopped = true
      } finally {
        try {
          cache?.close()
        } catch (err) {
          errors.push(err)
          stopped = true
        }
      }
    }
  }
  let close: (() => Promise<void>) | undefined
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  try {
    await stores.setup()
    if (!stopped) {
      close = await startEmulators()
      await Promise.all(Array.from({ length: workers }, worker))
    }
  } catch (err) {
    errors.push(err)
  } finally {
    try {
      await close?.()
    } catch (err) {
      errors.push(err)
    }
    try {
      await stores.teardown()
    } catch (err) {
      errors.push(err)
    }
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1)
    throw new AggregateError(errors, 'Platform-stats setup, run or teardown failed', {
      cause: errors[0],
    })
  return status
}
