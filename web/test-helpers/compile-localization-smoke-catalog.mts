import { resolve } from 'node:path'
import type { LocalizationCatalog } from '@vouchington/localization'
import { compileLocalizationSqlite, loadCatalogDirectory } from '@vouchington/localization-compiler'
import { readRouteSelectors } from '../route-selectors.mts'

const output = process.argv[2]
if (!output) throw new TypeError('Missing smoke catalog output path')

const { chromeSelector, routes } = readRouteSelectors()
const selectorIds = [chromeSelector]
const selectorsByPath = new Map(routes.map(route => [route.pattern, route.selectorId]))
for (const pattern of ['/', '/posts', '/explore', '/plans', '/email/unsubscribe']) {
  const selector = selectorsByPath.get(pattern)
  if (!selector) throw new TypeError(`Missing smoke route selector for ${pattern}`)
  selectorIds.push(selector)
}
const { catalog } = await loadCatalogDirectory('localization/catalog')
const routeSelectors = (catalog.routeSelectors ?? []).filter(
  row => row.consumer === 'web' && selectorIds.includes(row.selectorId),
)
for (const selectorId of selectorIds) {
  if (!routeSelectors.some(row => row.selectorId === selectorId))
    throw new TypeError(`Smoke catalog has no registered selector for ${selectorId}`)
}
const routeMembership = (catalog.routeMembership ?? []).filter(
  row => row.consumer === 'web' && selectorIds.includes(row.selectorId),
)
const aliases = catalog.aliases.filter(
  row =>
    row.consumer === 'web' && routeMembership.some(membership => membership.alias === row.alias),
)
const copyIds = new Set(aliases.map(alias => alias.copyId))
const copies = catalog.copies.filter(copy => copyIds.has(copy.id))
if (copies.length === 0) throw new TypeError('Smoke catalog has no web copy')
const smokeCatalog: LocalizationCatalog = {
  copies,
  aliases,
  translations: Object.fromEntries(
    Object.entries(catalog.translations).map(([locale, rows]) => [
      locale,
      rows.filter(row => copyIds.has(row.id)),
    ]),
  ),
  routeMembership,
  routeSelectors,
  tags: Object.fromEntries(
    Object.entries(catalog.tags ?? {}).filter(([copyId]) => copyIds.has(copyId)),
  ),
}

const resolvedOutput = resolve(output)
process.stdout.write(`Compiling ${copies.length} smoke messages...\n`)
process.stdout.write(`${compileLocalizationSqlite(smokeCatalog, resolvedOutput)}\n`)
