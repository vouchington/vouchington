import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export interface CatalogSnapshot {
  output: string
  revision: string
  markerRetained: boolean
}

const [, , root] = process.argv
if (!root) throw new Error('Expected the localization fixture root')
const packagesRoot = join(root, 'packages')
const overrides = new Map([
  ['@vouchington/localization', join(packagesRoot, 'localization/dist/index.mjs')],
  [
    '@vouchington/localization-compiler',
    join(packagesRoot, 'localization-compiler/dist/index.mjs'),
  ],
])
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    const path = overrides.get(specifier)
    if (path && context.parentURL?.endsWith('/local-catalog.mts')) {
      return { url: pathToFileURL(path).href, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { ensureLocalLocalizationCatalog, localCatalogPaths } = await import('../local-catalog.mts')
hook.deregister()

const paths = localCatalogPaths(root)
const marker = Buffer.from('local-catalog-unchanged-marker')

async function compile(): Promise<CatalogSnapshot> {
  const output = await ensureLocalLocalizationCatalog(paths)
  return {
    output,
    revision: readFileSync(`${output}.revision`, 'utf8'),
    markerRetained: readFileSync(output).includes(marker),
  }
}

const initial = await compile()
appendFileSync(paths.output, marker)
const unchanged = await compile()

writeFileSync(
  join(packagesRoot, 'localization/package.json'),
  '{"name":"@vouchington/localization","version":"0.1.1"}\n',
)
const localizationChanged = await compile()

appendFileSync(paths.output, marker)
writeFileSync(
  join(packagesRoot, 'localization-compiler/package.json'),
  '{"name":"@vouchington/localization-compiler","version":"0.1.1"}\n',
)
const compilerChanged = await compile()

process.stdout.write(JSON.stringify({ initial, unchanged, localizationChanged, compilerChanged }))
