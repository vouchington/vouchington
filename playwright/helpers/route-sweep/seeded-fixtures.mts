import { SEEDED_ROUTE_SWEEP_DEFAULTS, type RouteSweepFixtures } from './catalog.mts'

/** Resolves a swept route from the global seed alone, without records of its own. */
export const SEEDED_ROUTE_SWEEP_FIXTURES: RouteSweepFixtures = {
  ...SEEDED_ROUTE_SWEEP_DEFAULTS,
  communitySlug: SEEDED_ROUTE_SWEEP_DEFAULTS.popularCommunitySlug,
  editableDiscussionId: SEEDED_ROUTE_SWEEP_DEFAULTS.discussionId,
}
