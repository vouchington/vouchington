import { randomUUID } from 'node:crypto'
import { registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import { enqueueBulkPostPublicationEffects } from '@queues/post-publication/enqueues'
import { invalidate } from '@services/entity-cache/invalidate'
import type { PublicationCapturedKey } from '@voucha/types/post-publication'
import { hashCapturedPublicationKeys, splitCapturedPublicationKeys } from './captured-keys.mts'
import { postPublicationScopeIdentifier } from './lock.mts'
import type { PostPublicationReason, PostPublicationScope } from './types.mts'

type CapturedPublicationChange = {
  scope: PostPublicationScope
  reason: PostPublicationReason
  keys: readonly PublicationCapturedKey[]
  /** Reuse only when a bounded page belongs to this same logical mutation. */
  changeId?: string
  /** Extra preimage pages never restart the logical change's scope discovery. */
  scopeStart?: boolean
}

/**
 * Registers immutable captured changes on the caller's transaction scope as one post-commit bulk
 * enqueue. Returns each change's id in input order.
 */
export function enqueueBulkCapturedPublicationChangesAfterCommit(
  query: TransactionQuery,
  captures: readonly CapturedPublicationChange[],
): string[] {
  const changeIds = captures.map(capture => capture.changeId ?? randomUUID())
  const payloads = captures.flatMap((capture, index) => {
    const id = postPublicationScopeIdentifier(capture.scope)
    const scope = { type: capture.scope.type, id }
    const postId = capture.scope.type === 'post' ? capture.scope.postId : null
    return splitCapturedPublicationKeys(capture.keys).map((keys, chunkIndex) => ({
      changeId: changeIds[index]!,
      postId,
      scope,
      reason: capture.reason,
      keys,
      keyHash: hashCapturedPublicationKeys(keys),
      chunkIndex,
      scopeStart: capture.scopeStart !== false && chunkIndex === 0,
      scopeTopicKeysCaptured: capture.keys.some(key => key.kind === 'impact_topic'),
      keyOffset: 0,
    }))
  })
  // The author's own view of their profile counts every post they write, so it is evicted as soon
  // as the change commits rather than when the effects job runs.
  const authorIds = captures.flatMap(capture =>
    capture.keys.flatMap(key => (key.kind === 'identity_author' ? [key.uuidValue] : [])),
  )
  // A community page counts its public posts, so the communities named at capture are evicted at
  // commit too. The effects job evicts those it only learns from live posts, such as an author's.
  const communityIds = captures.flatMap(capture =>
    capture.keys.flatMap(key =>
      key.kind === 'identity_community' || key.kind === 'impact_community' ? [key.uuidValue] : [],
    ),
  )
  // Detail reads use the resolved ID. Expire captured discussion totals before a reload
  // can race the effects worker, which also reconciles aliases and live relationships.
  const rootIds = captures.flatMap(({ scope, keys }) => {
    if (scope.type !== 'post') return []
    return keys.flatMap(key =>
      key.kind === 'impact_post' && key.uuidValue !== scope.postId ? [key.uuidValue] : [],
    )
  })
  // Register on this query's action scope, so a rolled-back nested transaction drops its jobs.
  registerPostCommitAction(query, async () => {
    await Promise.all([
      enqueueBulkPostPublicationEffects(payloads),
      rootIds.length > 0 ? invalidate.post_metrics_by_id(rootIds) : undefined,
      authorIds.length > 0 ? invalidate.profile_metrics_by_id(...authorIds) : undefined,
      communityIds.length > 0 ? invalidate.community_metrics(...new Set(communityIds)) : undefined,
    ])
  })
  return changeIds
}

/** Registers one immutable captured change on the caller's transaction scope. */
export function enqueueCapturedPublicationChangeAfterCommit(
  query: TransactionQuery,
  capture: CapturedPublicationChange,
): string {
  return enqueueBulkCapturedPublicationChangesAfterCommit(query, [capture])[0]!
}
