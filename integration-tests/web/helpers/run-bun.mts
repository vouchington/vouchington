import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import {
  backendAliases,
  workerRuntimeTestingInline,
} from '../../../test-helpers/vitest-config/aliases.mts'
import { runWebChild } from '../../../test-helpers/bun-test/web-child.mts'

const [bun, ...args] = process.argv.slice(2)
if (!bun) throw new Error('Expected Bun executable and test arguments')

// The Node parent runs the same global setup as Vitest. Use its workspace aliases for
// setupDataStores and its in-memory queue adapter while loading the service graph.
const aliases = backendAliases()
registerHooks({
  resolve(specifier, context, next) {
    const importer = context.parentURL ?? ''
    if (
      importer.includes('/node_modules/') &&
      !workerRuntimeTestingInline.some(name => importer.includes(`/node_modules/${name}/`))
    )
      return next(specifier, context)
    for (const { find, replacement } of aliases) {
      if (!(find instanceof RegExp && find.test(specifier))) continue
      const path = specifier.replace(find, replacement)
      for (const file of [`${path}.mts`, `${path}/index.mts`, path]) {
        if (existsSync(file)) return next(pathToFileURL(file).href, context)
      }
    }
    return next(specifier, context)
  },
})

const result = await runWebChild(bun, args, {
  setup: async () => {
    const { default: setup } = await import('./global-setup.mts')
    return setup()
  },
})
process.exitCode = result.status
