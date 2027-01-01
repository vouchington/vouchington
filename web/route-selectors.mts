import { readFileSync } from 'node:fs'
import { CHROME_SELECTOR_ID, routeSelectorId } from '@vouchington/localization'

const ROUTES_FILE = new URL('../localization/catalog/routes.json', import.meta.url)

export interface RouteMembershipRow {
  consumer: string
  pattern: string
  alias?: string
}

export interface RouteSelectors {
  chromeSelector: string
  routes: { pattern: string; selectorId: string; hasMembership: boolean }[]
}

/** Derives the selector ids from the committed list of routes. */
export function routeSelectorsFrom(rows: readonly RouteMembershipRow[]): RouteSelectors {
  const aliasesByPattern = new Map<string, string[]>()
  for (const { consumer, pattern, alias } of rows) {
    if (consumer !== 'web') continue
    const aliases = aliasesByPattern.get(pattern) ?? []
    if (alias !== undefined) aliases.push(alias)
    aliasesByPattern.set(pattern, aliases)
  }
  if (!aliasesByPattern.delete(CHROME_SELECTOR_ID))
    throw new Error(`The route catalog has no ${CHROME_SELECTOR_ID} rows`)
  return {
    chromeSelector: CHROME_SELECTOR_ID,
    routes: [...aliasesByPattern].map(([pattern, aliases]) => ({
      pattern,
      selectorId: routeSelectorId(pattern),
      hasMembership: aliases.length > 0,
    })),
  }
}

export function readRouteSelectors(): RouteSelectors {
  return routeSelectorsFrom(JSON.parse(readFileSync(ROUTES_FILE, 'utf8')) as RouteMembershipRow[])
}

export function renderRouteSelectors({ chromeSelector, routes }: RouteSelectors): string {
  return [
    '// GENERATED FILE - not committed. Written by web/generate-route-selectors.mts.',
    `export const WEB_CHROME_SELECTOR = ${JSON.stringify(chromeSelector)}`,
    'export const ROUTE_SELECTORS = [',
    ...routes.map(route => `  ${JSON.stringify(route)},`),
    ']',
    '',
  ].join('\n')
}
