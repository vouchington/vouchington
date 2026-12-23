import { SEEDED_ROUTE_SWEEP_DEFAULTS, type RouteSweepFixtures } from './catalog.mts'
import { DYNAMIC_SWEEP_RESOLVERS } from './dynamic-routes.mts'
import { countDynamicParts, malformedLink } from './malformed-links.mts'

/** Parents the route sweep has no address for. nested-malformed-links.spec.mts seeds each one. */
const SEEDED_NESTED_LINK_PARENTS = [
  '/bank-account/[id]',
  '/landing/[idOrUsername]',
  '/link/[id]',
  '/messages/modmail/[communitySlug]',
  '/source/[id]',
  '/url/[urlValue]',
] as const

export type NestedLinkParents = Record<(typeof SEEDED_NESTED_LINK_PARENTS)[number], string>

const SEEDED_FIXTURES: RouteSweepFixtures = {
  ...SEEDED_ROUTE_SWEEP_DEFAULTS,
  communitySlug: SEEDED_ROUTE_SWEEP_DEFAULTS.popularCommunitySlug,
  editableDiscussionId: SEEDED_ROUTE_SWEEP_DEFAULTS.discussionId,
}

/** Everything up to and including the first dynamic part, such as `/card/[id]`. */
export function nestedLinkParent(pattern: string): string {
  return pattern.slice(0, pattern.indexOf(']') + 1)
}

/** Routes with a dynamic part under another one, such as `/card/[id]/posts/[postId]`. */
export function nestedLinkPatterns(patterns: readonly string[]): string[] {
  // Fediverse instances are off by default, so no instance page can be a real parent.
  return patterns.filter(
    pattern => countDynamicParts(pattern) > 1 && !pattern.startsWith('/instance/'),
  )
}

/** Nested routes whose parent has no real address, so the nested link test could not open them. */
export function nestedLinksWithoutParent(patterns: readonly string[]): string[] {
  const seeded = new Set<string>(SEEDED_NESTED_LINK_PARENTS)
  return nestedLinkPatterns(patterns).filter(pattern => {
    const parent = nestedLinkParent(pattern)
    return !seeded.has(parent) && !DYNAMIC_SWEEP_RESOLVERS[parent]
  })
}

/** Resolves a parent to a real address: from `parents`, else from the seeded route sweep. */
export function resolveNestedLinkParent(
  parent: string,
  parents: Readonly<Partial<Record<string, string>>>,
): string {
  const path = parents[parent] ?? DYNAMIC_SWEEP_RESOLVERS[parent]?.resolve(SEEDED_FIXTURES)
  if (!path) throw new Error(`No real address for ${parent}. Add one to the nested link test.`)
  return path
}

/** Keeps the parent real and makes the part after it impossible. */
export function nestedMalformedLink(
  pattern: string,
  parents: Readonly<Partial<Record<string, string>>>,
): string {
  const parent = nestedLinkParent(pattern)
  const rest = malformedLink(pattern.slice(parent.length))
  return `${resolveNestedLinkParent(parent, parents)}${rest}`
}
