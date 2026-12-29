import { afterAll, beforeEach } from 'vitest'

type Builder = {
  onLoad(options: { filter: RegExp }, callback: (args: { path: string }) => Promise<void>): void
}

// In shared workers preload hooks run once. Register from the entrypoint loader
// so Vitest's reverse afterAll order puts cleanup after the file's own hooks.
export function registerSharedFileHooks(start: (file: string) => () => Promise<void>) {
  const { Bun } = globalThis as unknown as {
    Bun: { main: string; plugin(options: { name: string; setup(build: Builder): void }): void }
  }
  let active: { file: string; cleanup: () => Promise<void> } | undefined
  let failure: Error | undefined
  async function finish() {
    if (!active) return
    const { file, cleanup } = active
    active = undefined
    try {
      await cleanup()
    } catch (err) {
      failure = new Error(`Shared worker cleanup failed for ${file}: ${String(err)}`, {
        cause: err,
      })
      throw failure
    }
  }
  Bun.plugin({
    name: 'shared-store-files',
    setup(build) {
      build.onLoad({ filter: /\.test\.mts$/ }, async ({ path }) => {
        if (path !== Bun.main) return
        // Skipped files and collection errors can bypass the file hook.
        await finish()
        if (failure) throw failure
        active = { file: path, cleanup: start(path) }
        afterAll(finish)
      })
    },
  })
  beforeEach(() => {
    if (active?.file !== Bun.main) throw new Error(`Missing shared file setup for ${Bun.main}`)
  })
  afterAll(finish)
}
