// Opt-in preload for the in-memory adapter. Install before the shared aliases. Bun
// keeps node_modules across vi.resetModules(), including the adapter's queue map.
// Give the published modules local identities and load their original bytes.
import { readFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { workerAttachmentChecks } from './worker-attachment-checks.mts'

type PluginBuilder = {
  onResolve(
    options: { filter: RegExp },
    callback: (args: { path: string; importer: string }) => { path: string } | undefined,
  ): void
  onLoad(
    options: { filter: RegExp },
    callback: (args: {
      path: string
    }) => { contents: string; loader: 'js' } | { exports: object; loader: 'object' } | undefined,
  ): void
}
const { plugin, resolveSync } = (
  globalThis as unknown as {
    Bun: {
      plugin(options: { name: string; setup(build: PluginBuilder): void }): void
      resolveSync(specifier: string, from: string): string
    }
  }
).Bun

const adapter = '@vouchington/worker-runtime/testing'
const glideTesting = resolveSync('glide-mq/testing', import.meta.dirname)
const tracked = join(import.meta.dirname, 'worker-modules', 'tracked.mjs')
const sources = new Map<string, string>()
const modules = new Map<string, string>()

function inline(source: string) {
  let path = modules.get(source)
  if (!path) {
    path = join(import.meta.dirname, 'worker-modules', modules.size + extname(source))
    modules.set(source, path)
    sources.set(path, source)
  }
  return { path }
}

plugin({
  name: 'resettable-workers',
  setup(build) {
    // Keep both the worker factory and its in-memory queue in the same generation.
    build.onResolve(
      { filter: /^(?:@vouchington\/worker-runtime\/(?:glide-mq|testing)|glide-mq\/testing)$/ },
      ({ path, importer }) => {
        if (importer.includes('/node_modules/')) return
        if (path === adapter && importer !== import.meta.filename) return { path: tracked }
        return inline(resolveSync(path, import.meta.dirname))
      },
    )
    build.onResolve({ filter: /^\./ }, ({ path, importer }) => {
      const source = sources.get(importer)
      if (!source) return
      const resolved = resolveSync(path, dirname(source))
      // The SDK and @vouchington/queue-errors share these constructors. A
      // private copy breaks instanceof for terminal failures across the boundary.
      if (source === glideTesting && path === './errors') return { path: resolved }
      return inline(resolved)
    })
    build.onLoad({ filter: /\/worker-modules\// }, ({ path }) => {
      if (path === tracked) {
        // This preload's require resolves the public adapter itself, skipping
        // the tracking wrapper. Only the isolated preload keeps its checker.
        const api =
          require('@vouchington/worker-runtime/testing') as typeof import('@vouchington/worker-runtime/testing')
        workerAttachmentChecks.add(api.getUnexpectedAttachedTestWorkerQueueNames)
        return { exports: api, loader: 'object' }
      }
      const source = sources.get(path)
      return source ? { contents: readFileSync(source, 'utf8'), loader: 'js' } : undefined
    })
  },
})
