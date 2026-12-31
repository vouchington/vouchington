import type { ListResponse } from '@/types/api-responses'
import type { RewardsProgramStatus } from '@/types/my'

export function statusDatePatch(
  original: RewardsProgramStatus | undefined,
  draft: { started_on: string; expires_on: string },
  retry: ReadonlySet<string> | undefined,
) {
  const payload: Record<string, string | null> = {}
  for (const field of ['started_on', 'expires_on'] as const) {
    const date = draft[field] || null
    if (!original || retry?.has(field) || date !== original[field]) payload[field] = date
  }
  return payload
}

export function mergeRewardsProgramStatusPages(
  pages: Array<ListResponse<RewardsProgramStatus>>,
  upserts: Map<string, RewardsProgramStatus>,
  deletedIds: Set<string>,
): RewardsProgramStatus[] {
  const statuses = new Map<string, RewardsProgramStatus>()
  for (const page of pages) {
    for (const status of page.results) statuses.set(status.id, status)
  }
  for (const [id, status] of upserts) statuses.set(id, status)
  for (const id of deletedIds) statuses.delete(id)
  return [...statuses.values()].toSorted((left, right) => left.id.localeCompare(right.id))
}
