import { CORE_BACKFILLS } from './backfills-core.mts'
import { EXISTING_DISPATCHER_BACKFILLS } from './backfills-existing-dispatchers.mts'
import type { BackfillEntry } from './backfills-types.mts'

export const BACKFILL_REGISTRY: BackfillEntry[] = [
  ...CORE_BACKFILLS,
  ...EXISTING_DISPATCHER_BACKFILLS,
]
