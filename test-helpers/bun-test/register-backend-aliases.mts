import { existsSync } from 'node:fs'
import { backendAliases, workerRuntimeTestingInline } from '../vitest-config/aliases.mts'

// Install the same workspace aliases and in-memory queue adapter before each
// coordinator imports global setup. External dependencies keep their own imports.
const aliases = backendAliases()
function resolveAlias(specifier: string, importer: string) {
  if (
    importer.includes('/node_modules/') &&
    !workerRuntimeTestingInline.some(name => importer.includes(`/node_modules/${name}/`))
  )
    return
  for (const { find, replacement } of aliases) {
    if (!(find instanceof RegExp && find.test(specifier))) continue
    const path = specifier.replace(find, replacement)
    for (const file of [`${path}.mts`, `${path}/index.mts`, path]) {
      if (existsSync(file)) return file
    }
  }
  return undefined
}

// This shared project only loads Node types.
type PluginBuilder = {
  onResolve(
    options: { filter: RegExp },
    callback: (args: { path: string; importer: string }) => { path: string } | undefined,
  ): void
}
const { Bun } = globalThis as unknown as {
  Bun: { plugin(options: { name: string; setup(build: PluginBuilder): void }): void }
}
Bun.plugin({
  name: 'backend-setup-aliases',
  setup(build) {
    for (const { find } of aliases) {
      if (!(find instanceof RegExp)) continue
      build.onResolve({ filter: find }, ({ path, importer }) => {
        const file = resolveAlias(path, importer)
        return file ? { path: file } : undefined
      })
    }
  },
})
