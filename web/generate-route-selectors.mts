import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRouteSelectors, renderRouteSelectors } from './route-selectors.mts'

const output = join(import.meta.dirname, 'lib/i18n/route-selectors.generated.mts')
const source = renderRouteSelectors(readRouteSelectors())
if (!existsSync(output) || readFileSync(output, 'utf8') !== source) {
  // Test runs and builds can start at the same time, so none may see a half-written file.
  const temporary = `${output}.${process.pid}.tmp`
  writeFileSync(temporary, source)
  renameSync(temporary, output)
}
