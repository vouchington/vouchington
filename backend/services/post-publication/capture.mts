import type { TransactionQuery } from '@data-stores/psql'
import { POST_PUBLICATION_REASONS, type PostPublicationChange } from './types.mts'
import { capturedPublicationKeys } from './captured-keys.mts'
import { enqueueBulkCapturedPublicationChangesAfterCommit } from './direct-capture.mts'
import { postPublicationScopeIdentifier } from './lock.mts'
import { changesProfileCounts, evictPostAuthorMetricsAfterCommit } from './evict-post-authors.mts'

const reasons = new Set<string>(POST_PUBLICATION_REASONS)

export async function recordPostPublicationChange(
  query: TransactionQuery,
  change: PostPublicationChange,
): Promise<string> {
  const [changeId] = await recordPostPublicationChangeBatch(query, [change])
  return changeId!
}

/** Registers each captured change on the caller's transaction. */
export async function recordPostPublicationChangeBatch(
  query: TransactionQuery,
  changes: readonly PostPublicationChange[],
): Promise<string[]> {
  for (const change of changes) {
    if (!reasons.has(change.reason))
      throw new TypeError(`Unsupported post publication reason: ${change.reason}`)
    const id = postPublicationScopeIdentifier(change.scope)
    if (typeof id !== 'string' || id.length === 0)
      throw new TypeError('Post publication scope requires an identifier')
  }
  const captures = changes.map(change => ({
    scope: change.scope,
    reason: change.reason,
    keys: capturedPublicationKeys(change),
  }))
  evictPostAuthorMetricsAfterCommit(
    query,
    captures.flatMap(({ scope, reason, keys }) =>
      scope.type === 'post' &&
      changesProfileCounts(reason) &&
      !keys.some(key => key.kind === 'identity_author')
        ? [scope.postId]
        : [],
    ),
  )
  return enqueueBulkCapturedPublicationChangesAfterCommit(query, captures)
}
