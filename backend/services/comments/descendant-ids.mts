import { read } from '@data-stores/psql'
import { isUUID } from '@modules/utils'
import { isModerationStaff } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import createError from 'http-errors'
import { buildCommentDescendantIdsStatement } from './descendant-ids-query.mts'
import {
  getCommentDescendantMaxDepth,
  getCommentDescendantReadLimits,
} from './placeholder-config.mts'

type DescendantRow = {
  head_ordinal: number
  id: string
  parent_post_id: string
  depth: number
  is_valid: boolean
  is_sentinel: boolean
  boundary_keep: boolean
}

function buildKeptPreviewIds(nodes: readonly DescendantRow[]): string[] {
  const byId = new Map(nodes.map(node => [node.id, node]))
  const kept = new Set(
    nodes.flatMap(node => (node.is_valid || node.boundary_keep ? [node.id] : [])),
  )
  for (const id of [...kept]) {
    let parentId = byId.get(id)?.parent_post_id
    while (parentId && byId.has(parentId) && !kept.has(parentId)) {
      kept.add(parentId)
      parentId = byId.get(parentId)?.parent_post_id
    }
  }
  return [...kept].toSorted()
}

/**
 * Inspect one bounded page of direct-child heads and preview their descendants in a single
 * recursive read. The continuation key belongs to the last inspected head, even when that head
 * was filtered or its preview was shorter than the requested result limit. Opening a returned
 * comment starts the same bounded service from that comment.
 */
export async function getVisibleCommentDescendantIdsPage(
  currentUser: PrivateUser | null,
  rootId: string,
  startId: string,
  options: { limit: number; afterId?: string },
): Promise<{
  results: string[]
  hasNextPage: boolean
  firstInspectedHeadId: string | null
  lastInspectedHeadId: string | null
}> {
  if (!isUUID(rootId)) throw createError(422, 'Invalid rootId')
  if (!isUUID(startId)) throw createError(422, 'Invalid startId')
  if (options.afterId && !isUUID(options.afterId)) throw createError(422, 'Invalid cursor')

  const eligibility = {
    currentUserId: currentUser?.id ?? null,
    isModerationStaff: isModerationStaff(currentUser),
  }
  const limits = getCommentDescendantReadLimits()
  const maxDepth = getCommentDescendantMaxDepth()
  const headLimit = Math.min(options.limit, limits.maxHeads)
  const statement = buildCommentDescendantIdsStatement({
    rootId,
    startId,
    headLimit,
    afterId: options.afterId,
    currentUserId: currentUser?.id ?? null,
    eligibility,
    maxDepth,
    maxChildrenPerHead: limits.maxChildrenPerHead,
    maxRows: limits.maxRows,
  })
  const { rows } = await read<DescendantRow>(statement.text, statement.values)

  const hasSentinel = rows.some(row => row.is_sentinel)
  const inspectedRows = rows.filter(row => !row.is_sentinel)
  const groupsByOrdinal = Map.groupBy(inspectedRows, row => row.head_ordinal)
  const headGroups = [...groupsByOrdinal.values()].map(nodes => ({
    headId: nodes.find(node => node.depth === 1)?.id ?? nodes[0]!.id,
    nodes,
  }))
  const totalHeadsCount = headGroups.length + (hasSentinel ? 1 : 0)
  const results: string[] = []
  let inspectedHeads = 0
  for (const group of headGroups) {
    inspectedHeads += 1
    const preview = buildKeptPreviewIds(group.nodes)
    results.push(...preview.slice(0, options.limit - results.length))
    if (results.length >= options.limit) break
  }

  return {
    results: results.toSorted(),
    hasNextPage: inspectedHeads < totalHeadsCount,
    firstInspectedHeadId: inspectedHeads > 0 ? headGroups[0]!.headId : null,
    lastInspectedHeadId: inspectedHeads > 0 ? headGroups[inspectedHeads - 1]!.headId : null,
  }
}
