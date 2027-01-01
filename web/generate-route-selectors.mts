import { join } from 'node:path'
import { readRouteSelectors, renderRouteSelectors } from './route-selectors.mts'
import { writeGeneratedFile } from './write-generated-file.mts'

writeGeneratedFile(
  join(import.meta.dirname, 'lib/i18n/route-selectors.generated.mts'),
  renderRouteSelectors(readRouteSelectors()),
)
