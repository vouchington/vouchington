import { SEEDED_ROUTE_SWEEP_DEFAULTS, type RouteSweepFixtures } from './catalog.mts'
import { DYNAMIC_SWEEP_RESOLVERS } from './dynamic-routes.mts'

const DYNAMIC_PART = /\[[^\]]+\]/g

const SEEDED_FIXTURES: RouteSweepFixtures = {
  ...SEEDED_ROUTE_SWEEP_DEFAULTS,
  communitySlug: SEEDED_ROUTE_SWEEP_DEFAULTS.popularCommunitySlug,
  editableDiscussionId: SEEDED_ROUTE_SWEEP_DEFAULTS.discussionId,
}

/** Everything up to and including the first dynamic part, such as `/card/[id]`. */
export function nestedLinkParent(pattern: string): string {
  return pattern.slice(0, pattern.indexOf(']') + 1)
}

export function isNestedRoutePattern(pattern: string): boolean {
  return (pattern.match(DYNAMIC_PART)?.length ?? 0) > 1
}

/** Resolves a parent to a real address: from `parents`, else from the seeded route sweep. */
export function resolveNestedLinkParent(
  parent: string,
  parents: Readonly<Record<string, string>>,
): string {
  const path = parents[parent] ?? DYNAMIC_SWEEP_RESOLVERS[parent]?.resolve(SEEDED_FIXTURES)
  if (!path) throw new Error(`No real address for ${parent}. Add one to the nested link test.`)
  return path
}

/** Keeps the parent real and makes the part after it impossible. */
export function nestedMalformedLink(
  pattern: string,
  parents: Readonly<Record<string, string>>,
  impossibleValue: string,
): string {
  const parent = nestedLinkParent(pattern)
  const rest = pattern.slice(parent.length).replaceAll(DYNAMIC_PART, impossibleValue)
  return `${resolveNestedLinkParent(parent, parents)}${rest}`
}
