// bun test preload for the backend suites that run under Bun (see ./run.mts). It gives every test
// process what vitest.config.mts gives the matching Vitest project: the env setup the config
// imports, the root fake-timer guard, and the module aliases from vitest-config/aliases.mts.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { backendAliases } from '../vitest-config/aliases.mts'

// Typed locally, like backend/scripts/build: the test-helpers tsconfig only loads Node's types.
type PluginBuilder = {
  onResolve(
    options: { filter: RegExp },
    callback: (args: { path: string }) => { path: string },
  ): void
  onLoad(
    options: { filter: RegExp },
    callback: (args: { path: string }) => { contents: string; loader: 'js' | 'ts' },
  ): void
}
const { plugin } = (
  globalThis as unknown as {
    Bun: { plugin(options: { name: string; setup(build: PluginBuilder): void }): void }
  }
).Bun

const root = resolve(import.meta.dirname, '../..')

// Bun answers `undici` with its own built-in before any resolver runs (#4240), so the Vitest alias
// to the installed package can't apply. Rewrite the specifier in source instead, as the production
// build does (backend/scripts/build/compile-source-rewrites.mts).
const UNDICI_SPECIFIER =
  /(\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)(['"])undici((?:\/[^'"]*)?)\2/g

plugin({
  name: 'vitest-aliases',
  setup(build) {
    for (const { find, replacement } of backendAliases()) {
      if (!(find instanceof RegExp) || find.test('undici')) continue
      build.onResolve({ filter: find }, ({ path }) => ({
        path: path.replace(find, replacement),
      }))
    }
    // Synchronous on purpose: an async onLoad turns CommonJS files into async modules, and
    // require() of those fails.
    build.onLoad({ filter: /\.(?:[cm]?[jt]s)$/ }, ({ path }) => {
      const source = readFileSync(path, 'utf8')
      const loader = /\.[cm]?ts$/.test(path) ? 'ts' : 'js'
      if (!source.includes('undici')) return { contents: source, loader }
      const requireFrom = createRequire(path)
      const contents = source.replace(
        UNDICI_SPECIFIER,
        (_match, prefix: string, quote: string, subpath: string) => {
          const target: string = subpath
            ? requireFrom.resolve(`undici${subpath}`)
            : join(dirname(requireFrom.resolve('undici/package.json')), 'index.js')
          return `${prefix}${quote}${target}${quote}`
        },
      )
      return { contents, loader }
    })
  },
})

await import(join(root, 'backend/test-helpers/s3-test-environment.mts'))
await import(join(root, 'backend/test-helpers/localization-test-environment.mts'))
await import(join(root, 'test-helpers/vitest.setup.fake-timer-guard.mts'))
