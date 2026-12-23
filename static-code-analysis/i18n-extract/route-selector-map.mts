import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { serializeCatalogTable } from '@vouchington/localization'
import { loadCatalogDirectory } from '@vouchington/localization-compiler'
import type { AnalysisBudgetOptions } from './analysis-budget.mts'
import {
  createDiagnosticsCollector,
  writeDiagnostics,
  type I18nDiagnosticsCollector,
} from './diagnostics.mts'
import { globalChromeFiles } from './global-chrome-files.mts'
import {
  assembleRouteAliasMap,
  assertCatalogAliases,
  type RouteAliasMap,
  type RouteAliasSource,
} from './route-alias-map-assembly.mts'
import {
  analyzeRouteDependencies,
  initialClosureFiles,
  reportsById,
} from './route-graph-analysis.mts'
import { assertScannableWebAliases } from './route-source-scan.mts'
import { discoverRoutes } from './route-tree.mts'
import { dependencyResult, scanDependencyResult } from './route-usage.mts'
import { assertResolvedImports } from './unresolved-imports.mts'

const ROOT = path.join(import.meta.dirname, '../..')
const APP_ROOT = 'web/app'
const ROUTES = path.join(ROOT, 'localization/catalog/routes.json')
const NAVBAR = 'web/components/navbar.tsx'

export {
  assembleRouteAliasMap,
  type RouteAliasMap,
  type RouteAliasSource,
} from './route-alias-map-assembly.mts'

export async function computeRouteAliasMap(
  knownAliases: ReadonlySet<string>,
  repoRoot: string = ROOT,
  appRoot: string = APP_ROOT,
  budget: AnalysisBudgetOptions = {},
  diagnostics?: I18nDiagnosticsCollector,
): Promise<RouteAliasMap> {
  if (budget.budgetMs !== undefined) budget.startedAt ??= performance.now()
  const discoverStart = performance.now()
  const [discovered, globalFiles] = await Promise.all([
    discoverRoutes(repoRoot, appRoot),
    globalChromeFiles(repoRoot, appRoot, NAVBAR),
  ])
  diagnostics?.phase('discover-routes', performance.now() - discoverStart)
  const analysisStart = performance.now()
  const analysis = await analyzeRouteDependencies(repoRoot, discovered, globalFiles, budget)
  diagnostics?.phase('analyze-project', performance.now() - analysisStart)
  const reports = reportsById(analysis)
  const initialFiles = initialClosureFiles(discovered, globalFiles, reports)
  assertResolvedImports(reports.get('resolve-check')?.result)
  const textCache = new Map<string, Promise<string>>()
  const quotedAliases = new Set<string>()
  const routeAliases: RouteAliasSource[] = []
  for (const [index, route] of discovered.entries()) {
    diagnostics?.closureComputed()
    // oxlint-disable-next-line no-await-in-loop -- scans share one text cache and report diagnostics in route order
    const aliases = await scanDependencyResult(
      repoRoot,
      initialFiles.get(route.pattern) ?? route.files,
      dependencyResult(reports.get(String(index)), route.pattern),
      textCache,
    )
    for (const alias of aliases) quotedAliases.add(alias)
    routeAliases.push({ pattern: route.pattern, aliases })
  }
  const globalAliases = new Set<string>()
  for (const [index, file] of globalFiles.entries()) {
    diagnostics?.closureComputed()
    // oxlint-disable-next-line no-await-in-loop -- scans share one text cache and report diagnostics in route order
    const aliases = await scanDependencyResult(
      repoRoot,
      initialFiles.get(`global:${file}`) ?? [file],
      dependencyResult(reports.get(`global:${index}`), file),
      textCache,
    )
    for (const alias of aliases) {
      quotedAliases.add(alias)
      globalAliases.add(alias)
    }
  }
  assertCatalogAliases(quotedAliases, knownAliases)
  return assembleRouteAliasMap(knownAliases, routeAliases, globalAliases)
}

export async function renderRouteMembership(
  repoRoot: string = ROOT,
  appRoot: string = APP_ROOT,
  diagnostics?: I18nDiagnosticsCollector,
): Promise<string> {
  const { catalog } = await loadCatalogDirectory(path.join(repoRoot, 'localization/catalog'))
  const aliases = new Set<string>()
  for (const row of catalog.aliases) if (row.consumer === 'web') aliases.add(row.alias)
  assertScannableWebAliases(aliases)
  const result = await computeRouteAliasMap(aliases, repoRoot, appRoot, {}, diagnostics)
  return serializeCatalogTable([
    ...(result.chrome.length === 0
      ? [{ consumer: 'web', pattern: 'web.chrome' }]
      : result.chrome.map(alias => ({ consumer: 'web', pattern: 'web.chrome', alias }))),
    ...result.routes.flatMap(route =>
      route.aliases.length === 0
        ? [{ consumer: 'web', pattern: route.pattern }]
        : route.aliases.map(alias => ({ consumer: 'web', pattern: route.pattern, alias })),
    ),
  ])
}

export async function writeRouteMembership(
  check = false,
  diagnosticsEnabled = false,
): Promise<void> {
  const diagnostics = diagnosticsEnabled ? createDiagnosticsCollector() : undefined
  const totalStart = performance.now()
  const membership = await renderRouteMembership(ROOT, APP_ROOT, diagnostics?.collector)
  if (!check) writeFileSync(ROUTES, membership)
  else if (readFileSync(ROUTES, 'utf8') !== membership)
    throw new Error(`${ROUTES} is stale; regenerate it`)
  diagnostics?.collector.phase('total', performance.now() - totalStart)
  if (diagnostics) writeDiagnostics(diagnostics.summary())
}

if (import.meta.main) {
  await writeRouteMembership(
    process.argv.includes('--check'),
    process.argv.includes('--diagnostics'),
  )
  console.log('Web route catalog membership is up to date.')
}
