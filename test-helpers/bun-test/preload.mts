// bun test preload for the backend suites that run under Bun (see ./run.mts). It gives every test
// process what vitest.config.mts gives the matching Vitest project: the env setup the config
// imports, the root fake-timer guard, and the module aliases from vitest-config/aliases.mts.
import { join, resolve } from 'node:path'
import { backendAliases, workerRuntimeTestingInline } from '../vitest-config/aliases.mts'

// Typed locally, like backend/scripts/build: the test-helpers tsconfig only loads Node's types.
type PluginBuilder = {
  onResolve(
    options: { filter: RegExp },
    callback: (args: { path: string; importer: string }) => { path: string } | undefined,
  ): void
}
const { plugin } = (
  globalThis as unknown as {
    Bun: { plugin(options: { name: string; setup(build: PluginBuilder): void }): void }
  }
).Bun

const root = resolve(import.meta.dirname, '../..')

// Vitest leaves installed packages to Node, so its aliases reach only repository files and the
// packages it inlines. Aliasing every package's imports would also need workspaces that a job's
// filtered install leaves out.
const usesAliases = (importer: string) =>
  !importer.includes('/node_modules/') ||
  workerRuntimeTestingInline.some(name => importer.includes(`/node_modules/${name}/`))

plugin({
  name: 'vitest-aliases',
  setup(build) {
    for (const { find, replacement } of backendAliases()) {
      if (!(find instanceof RegExp) || find.test('undici')) continue
      build.onResolve({ filter: find }, ({ path, importer }) =>
        usesAliases(importer) ? { path: path.replace(find, replacement) } : undefined,
      )
    }
  },
})

await import(join(root, 'backend/test-helpers/s3-test-environment.mts'))
await import(join(root, 'backend/test-helpers/localization-test-environment.mts'))
await import(join(root, 'test-helpers/vitest.setup.fake-timer-guard.mts'))
