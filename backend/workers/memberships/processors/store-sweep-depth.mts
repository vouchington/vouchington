import { getPagedDispatchLimit } from '@data-stores/valkey-glide-mq/paged-dispatcher-config'
import { memberships } from '@queues/memberships/queues'

// The next hourly job resumes from the saved cursor when a page is skipped.
export async function isStoreSweepOverDepthLimit(): Promise<boolean> {
  const counts = await memberships.getJobCounts()
  const depth = (counts.waiting ?? 0) + (counts.active ?? 0) + (counts.delayed ?? 0)
  return depth > getPagedDispatchLimit('memberships_max_depth')
}
