import { platformStatsCacheUrls } from '../vitest.platform-stats-cache-container.mts'

interface Cache {
  url: string
  close(): void
}

export async function setupPlatformStats(
  env: NodeJS.ProcessEnv,
  stores: { setup(): Promise<void>; teardown(): Promise<void> },
  createCache: () => Promise<Cache>,
) {
  let cache: Cache | undefined
  async function close(errors: unknown[] = []) {
    try {
      cache?.close()
    } catch (err) {
      errors.push(err)
    }
    try {
      await stores.teardown()
    } catch (err) {
      errors.push(err)
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length > 1) {
      throw new AggregateError(
        errors,
        'Platform-stats setup or cache removal and store teardown failed',
        {
          cause: errors[0],
        },
      )
    }
  }

  try {
    await stores.setup()
    cache = await createCache()
    Object.assign(env, process.env, platformStatsCacheUrls(cache.url), {
      BUN_TEST_PROJECT_ALIASES: '[]',
    })
  } catch (err) {
    await close([err])
  }
  return () => close()
}
