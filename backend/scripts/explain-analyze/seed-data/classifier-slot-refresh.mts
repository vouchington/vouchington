import type { TransactionQuery } from '@data-stores/psql'
import { communitySearchTrendingId } from './community-search-trending.mts'
import { seedUuid } from './common.mts'

const SLOT_OWNERS = 120
export const SLOTS_PER_OWNER = 6
export const CLASSIFIER_SLOT_REFRESH_ROWS = SLOT_OWNERS * SLOTS_PER_OWNER

/** The first two owners have Plus and Pro memberships from the ordinary EXPLAIN seed. */
export async function seedClassifierSlotRefresh(transaction: TransactionQuery): Promise<void> {
  const communityIds = Array.from({ length: CLASSIFIER_SLOT_REFRESH_ROWS }, (_, index) =>
    communitySearchTrendingId(index),
  )
  const ownerIds = Array.from({ length: SLOT_OWNERS }, (_, index) =>
    seedUuid(index === 0 ? 0 : index === 1 ? 2 : 1_000 + index, '01'),
  )
  await transaction(
    `/* seedClassifierSlotRefresh */
     WITH allocations AS (
       SELECT community.id AS community_id, owner.id AS user_id,
              ((community.ordinal - 1) % $3 + 1)::int AS slot_number
       FROM unnest($1::uuid[]) WITH ORDINALITY AS community(id, ordinal)
       JOIN unnest($2::uuid[]) WITH ORDINALITY AS owner(id, ordinal)
         ON owner.ordinal = (community.ordinal - 1) / $3 + 1
     ), moderators AS (
       INSERT INTO community_members (community_id, user_id, role)
       SELECT community_id, user_id, 'moderator' FROM allocations
     )
     INSERT INTO community_classifier_slots (community_id, user_id, slot_number)
     SELECT community_id, user_id, slot_number FROM allocations`,
    [communityIds, ownerIds, SLOTS_PER_OWNER],
  )
  await transaction('/* analyzeClassifierSlotRefresh */ ANALYZE community_classifier_slots')
}
