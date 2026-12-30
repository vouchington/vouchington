// bun test preload for the backend suites that run under Bun (see ./run.mts). It gives every test
// process what vitest.config.mts gives the matching Vitest project: the env setup the config
// imports, the root fake-timer guard, and the module aliases from vitest-config/aliases.mts.
import { dirname, join, relative, resolve } from 'node:path'
import { isLiveProviderProject } from '../vitest-live-provider-projects.ts'
import { backendAliases, workerRuntimeTestingInline } from '../vitest-config/aliases.mts'

// Typed locally, like backend/scripts/bun-compiler: the test-helpers tsconfig only loads Node's types.
type PluginBuilder = {
  onResolve(
    options: { filter: RegExp },
    callback: (args: { path: string; importer: string }) => { path: string } | undefined,
  ): void
}
const { main, plugin, resolveSync } = (
  globalThis as unknown as {
    Bun: {
      main: string
      plugin(options: { name: string; setup(build: PluginBuilder): void }): void
      resolveSync(specifier: string, from: string): string
    }
  }
).Bun

const root = resolve(import.meta.dirname, '../..')
const nativeGlideHelper = join(root, 'backend/test-helpers/native-glide-mq.mts')

// The tooling watchdog reads the same start/finish records with either runner.
async function createProgressRecorder(progressFile: string) {
  const { createFileProgressWriter, formatFileProgress } =
    await import('@vouchington/vitest/diagnostics')
  const write = createFileProgressWriter(progressFile)
  return (event: 'start' | 'finish', file: string) =>
    write(
      formatFileProgress(event, relative(root, file), undefined, Date.now(), '[backend-unit-file]'),
    )
}
const progressFile = process.env.VITEST_FILE_PROGRESS_FILE
const record = progressFile ? await createProgressRecorder(progressFile) : undefined

export function startSharedFileProgress(file: string) {
  record?.('start', file)
  return () => record?.('finish', file)
}

if (record && process.env.BUN_TEST_SHARED_STORES !== '1') {
  const { afterAll } = await import('vitest')
  afterAll(startSharedFileProgress(main))
}

// The running project's own resolve.alias, from run.mts. Registered before the backend aliases,
// as Vite applies a project's aliases ahead of the root config's.
type ProjectAlias = { prefix?: string; source?: string; flags?: string; replacement: string }
const projectAliases = JSON.parse(process.env.BUN_TEST_PROJECT_ALIASES ?? '[]') as ProjectAlias[]
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Vitest leaves installed packages to Node, so its aliases reach only repository files and the
// packages it inlines. Aliasing every package's imports would also need workspaces that a job's
// filtered install leaves out.
const usesAliases = (importer: string) =>
  !importer.includes('/node_modules/') ||
  workerRuntimeTestingInline.some(name => importer.includes(`/node_modules/${name}/`))

plugin({
  name: 'vitest-aliases',
  setup(build) {
    for (const { prefix, source, flags, replacement } of projectAliases) {
      const filter =
        prefix === undefined
          ? new RegExp(source ?? '', flags)
          : new RegExp(`^${escapeRegExp(prefix)}(?:/.*)?$`)
      build.onResolve({ filter }, ({ path, importer }) => {
        const target =
          prefix === undefined
            ? path.replace(filter, replacement)
            : replacement + path.slice(prefix.length)
        return { path: resolveSync(target, importer ? dirname(importer) : root) }
      })
    }
    // The web setup file mocks `server-only`, but Bun still loads the real module for a `require()`
    // of a mocked CommonJS package, and that one throws. Use the package's own empty build, which
    // its `react-server` export gives Next.js.
    build.onResolve({ filter: /^server-only$/ }, ({ path, importer }) => ({
      path: join(dirname(resolveSync(path, importer ? dirname(importer) : root)), 'empty.js'),
    }))
    for (const { find, replacement } of backendAliases()) {
      if (!(find instanceof RegExp) || find.test('undici')) continue
      build.onResolve({ filter: find }, ({ path, importer }) => {
        // Bun also routes createRequire().resolve() through plugins. The native
        // lifecycle harness needs the installed SDK alongside the test adapter.
        if (path === 'glide-mq' && importer === nativeGlideHelper) return
        return usesAliases(importer) ? { path: path.replace(find, replacement) } : undefined
      })
    }
  },
})

await import(join(root, 'backend/test-helpers/s3-test-environment.mts'))
await import(join(root, 'backend/test-helpers/localization-test-environment.mts'))
await import(join(root, 'test-helpers/vitest.setup.fake-timer-guard.mts'))

// Bun's native fetch bypasses the Node DNS and socket hooks installed above. Run the
// destination through the patched lookup so the same policy records even caught errors.
type BunFetchOptions = RequestInit & { proxy?: false | string | URL | { url: string | URL } }
const nativeFetch = globalThis.fetch
const { lookup } = process.getBuiltinModule('node:dns').promises
async function checkDestination({ hostname }: URL) {
  await lookup(hostname.startsWith('[') ? hostname.slice(1, -1) : hostname)
}
globalThis.fetch = Object.assign(async function guardedFetch(
  input: Parameters<typeof fetch>[0],
  init?: BunFetchOptions,
) {
  if (isLiveProviderProject()) return nativeFetch(input, init)
  const isRequest = typeof input === 'object' && 'url' in input
  const url = new URL(isRequest ? input.url : input)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return nativeFetch(input, init)
  await checkDestination(url)
  const proxy = init?.proxy
  if (proxy) {
    await checkDestination(new URL(typeof proxy === 'object' && 'url' in proxy ? proxy.url : proxy))
  }

  // Native redirects would bypass lookup again. Tests following redirects must
  // request each target explicitly so every hop goes through the guard.
  const redirect = init?.redirect ?? (isRequest ? input.redirect : undefined)
  return nativeFetch(input, { ...init, redirect: redirect === 'manual' ? 'manual' : 'error' })
}, nativeFetch)

// Bun can start a file's tests before its jsdom page has fired `load`. Code that waits for `load`,
// such as the idle dialog preloads, would then run partway through a test, or after it.
const { document: page } = globalThis as unknown as {
  document?: EventTarget & { readyState: string; defaultView: EventTarget }
}
if (page && page.readyState !== 'complete') {
  await new Promise(loaded => {
    page.defaultView.addEventListener('load', loaded, { once: true })
  })
}
