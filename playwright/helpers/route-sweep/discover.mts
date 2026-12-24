import { globSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  ADMIN_ONLY_STATIC_PATTERNS,
  AUTHENTICATED_STATIC_PATTERNS,
  COMMUNITY_OWNER_CORE_PATTERNS,
  PLUS_SWEEP_PATTERNS,
  ROUTE_SWEEP_EXCLUDED_PATTERNS,
  SIGNED_OUT_REDIRECT_PATTERNS,
  SITE_MODERATOR_CORE_PATTERNS,
  SITE_MODERATOR_PATTERNS,
  type RouteSweepFixtures,
  type RouteSweepPersona,
} from './catalog.mts'
import { DYNAMIC_SWEEP_RESOLVERS } from './dynamic-routes.mts'
import {
  DYNAMIC_ALIAS_OR_FEATURE_SCOPED_PATTERNS,
  REDIRECT_PATTERNS,
  TOPIC_FAMILY_PREFIXES,
} from './aliases.mts'

type ClassifiedAppRoute =
  | { kind: 'excluded'; pattern: string; reason: string }
  | { kind: 'admin-only'; pattern: string }
  | { kind: 'alias'; pattern: string; canonical: string }
  | {
      kind: 'sweep'
      pattern: string
      personas: readonly RouteSweepPersona[]
      resolve: (fixtures: RouteSweepFixtures) => string
    }

export type SweepRouteEntry = Extract<ClassifiedAppRoute, { kind: 'sweep' }>

function webAppDirectory(repoRoot = resolve(import.meta.dirname, '../../..')): string {
  return resolve(repoRoot, 'web/app')
}

/** Next.js serves a page from either extension. */
export function isPageFile(path: string): boolean {
  return /(?:^|\/)page\.tsx?$/.test(path)
}

export function pageFileToRoutePattern(relativePageFile: string): string {
  const normalized = relativePageFile.replaceAll('\\', '/').replace(/(?:^|\/)page\.tsx?$/, '')
  const segments = normalized
    .split('/')
    .filter(segment => segment.length > 0 && !(segment.startsWith('(') && segment.endsWith(')')))
  return `/${segments.join('/')}`
}

export function discoverAppRoutePatterns(appDir = webAppDirectory()): string[] {
  const files = globSync('**/page.{ts,tsx}', { cwd: appDir })
  const patterns = new Set(files.map(pageFileToRoutePattern))
  return [...patterns].toSorted()
}

function isTopicSettingsPattern(pattern: string): boolean {
  return TOPIC_FAMILY_PREFIXES.some(
    prefix => pattern === `${prefix}/settings` || pattern.startsWith(`${prefix}/settings/`),
  )
}

function getTopicFactoryCanonical(pattern: string): string | null {
  for (const prefix of TOPIC_FAMILY_PREFIXES) {
    if (pattern === prefix || pattern.startsWith(`${prefix}/`)) {
      if (prefix === '/instance/[id]') return 'fediverse feature flag (off by default)'
      const suffix = pattern.slice(prefix.length)
      return `/card/[id]${suffix}`
    }
  }
  return null
}

function personasForStaticRoute(
  pattern: string,
  isAuthenticatedOnly: boolean,
): RouteSweepPersona[] {
  const personas: RouteSweepPersona[] = isAuthenticatedOnly ? ['member'] : ['signed-out', 'member']
  if (isAuthenticatedOnly && SIGNED_OUT_REDIRECT_PATTERNS.has(pattern)) {
    personas.unshift('signed-out')
  }
  if (PLUS_SWEEP_PATTERNS.has(pattern)) personas.push('plus')
  if (COMMUNITY_OWNER_CORE_PATTERNS.has(pattern)) personas.push('community-owner')
  if (SITE_MODERATOR_CORE_PATTERNS.has(pattern)) personas.push('site-moderator')
  return personas
}

export function classifyAppRoutePattern(pattern: string): ClassifiedAppRoute {
  const exclusionReason = ROUTE_SWEEP_EXCLUDED_PATTERNS[pattern]
  if (exclusionReason) {
    return { kind: 'excluded', pattern, reason: exclusionReason }
  }
  if (
    pattern === '/admin' ||
    pattern.startsWith('/admin/') ||
    ADMIN_ONLY_STATIC_PATTERNS.has(pattern) ||
    isTopicSettingsPattern(pattern)
  ) {
    return { kind: 'admin-only', pattern }
  }

  const dynamicEntry = DYNAMIC_SWEEP_RESOLVERS[pattern]
  if (dynamicEntry) {
    return { kind: 'sweep', pattern, ...dynamicEntry }
  }

  const aliasTarget =
    DYNAMIC_ALIAS_OR_FEATURE_SCOPED_PATTERNS[pattern] ?? REDIRECT_PATTERNS[pattern]
  if (aliasTarget) {
    return { kind: 'alias', pattern, canonical: aliasTarget }
  }

  if (pattern.includes('[')) {
    const topicCanonical = getTopicFactoryCanonical(pattern)
    // An unregistered page under a topic type is an alias only if its canonical page is swept.
    const isKnown = !topicCanonical?.startsWith('/') || DYNAMIC_SWEEP_RESOLVERS[topicCanonical]
    if (topicCanonical && isKnown) {
      return { kind: 'alias', pattern, canonical: topicCanonical }
    }
    throw new Error(
      `Unmapped dynamic route in web/app: ${pattern}. Register it in playwright/helpers/route-sweep/.`,
    )
  }

  if (SITE_MODERATOR_PATTERNS.has(pattern)) {
    return {
      kind: 'sweep',
      pattern,
      personas: ['site-moderator'],
      resolve: () => pattern,
    }
  }

  const isAuthenticatedOnly =
    pattern.startsWith('/my/') ||
    pattern.startsWith('/feed/') ||
    AUTHENTICATED_STATIC_PATTERNS.has(pattern)

  return {
    kind: 'sweep',
    pattern,
    personas: personasForStaticRoute(pattern, isAuthenticatedOnly),
    resolve: () => pattern,
  }
}

export function buildPersonaSweepPlan(
  patterns: readonly string[],
): Record<RouteSweepPersona, SweepRouteEntry[]> {
  const classified = patterns.map(classifyAppRoutePattern)
  const sweepEntries = classified.filter(
    (entry): entry is SweepRouteEntry => entry.kind === 'sweep',
  )

  const plan: Record<RouteSweepPersona, SweepRouteEntry[]> = {
    'signed-out': [],
    member: [],
    plus: [],
    'community-owner': [],
    'site-moderator': [],
  }
  for (const entry of sweepEntries) {
    for (const persona of entry.personas) {
      plan[persona].push(entry)
    }
  }
  return plan
}

export function chunkItems<T>(items: readonly T[], chunkSize: number): T[][] {
  if (chunkSize < 1) throw new Error('chunkSize must be >= 1')
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize))
  }
  return chunks
}
