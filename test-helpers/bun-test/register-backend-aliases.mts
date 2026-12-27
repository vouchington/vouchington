import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import { backendAliases, workerRuntimeTestingInline } from '../vitest-config/aliases.mts'

// Node coordinators need Vitest's workspace aliases and in-memory queue adapter before
// importing the global setup that loads the backend service graph.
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
