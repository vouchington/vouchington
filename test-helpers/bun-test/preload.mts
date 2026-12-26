// bun test preload for the backend suites that run under Bun (see ./run.mts). It gives every test
// process what vitest.config.mts gives the matching Vitest project: the env setup the config
// imports, the root fake-timer guard, and the module aliases from vitest-config/aliases.mts.
import { join, resolve } from 'node:path'
import { backendAliases } from '../vitest-config/aliases.mts'

// Typed locally, like backend/scripts/build: the test-helpers tsconfig only loads Node's types.
type PluginBuilder = {
  onResolve(
    options: { filter: RegExp },
    callback: (args: { path: string }) => { path: string },
  ): void
}
const { plugin } = (
  globalThis as unknown as {
    Bun: { plugin(options: { name: string; setup(build: PluginBuilder): void }): void }
  }
).Bun

const root = resolve(import.meta.dirname, '../..')

plugin({
  name: 'vitest-aliases',
  setup(build) {
    for (const { find, replacement } of backendAliases()) {
      if (!(find instanceof RegExp) || find.test('undici')) continue
      build.onResolve({ filter: find }, ({ path }) => ({
        path: path.replace(find, replacement),
      }))
    }
  },
})

await import(join(root, 'backend/test-helpers/s3-test-environment.mts'))
await import(join(root, 'backend/test-helpers/localization-test-environment.mts'))
await import(join(root, 'test-helpers/vitest.setup.fake-timer-guard.mts'))
