import type { Post } from '@/types/posts'
import type { HeldCommentChange } from './comment-changes'
import type { CommentTreeViewModel } from './comment-tree-view-model'

type Results = CommentTreeViewModel['results']

/** A deleted leaf can be the only reason the server included a chain of masked ancestors. */
export function rememberReplyPosition(
  held: Record<string, HeldCommentChange>,
  reply: Post,
  results: Results,
  posts: Record<string, Post>,
) {
  const next = { ...held }
  const visited = new Set<string>()
  let id = reply.parent_post_id
  while (id && posts[id] && !visited.has(id)) {
    visited.add(id)
    const parent = posts[id]!
    const replyOrder = results.flatMap(r =>
      posts[r.id]?.parent_post_id === parent.id ? [r.id] : [],
    )
    next[id] = {
      ...held[id],
      replyOrder,
      placeholderParent: parent.placeholder_state ? parent : undefined,
    }
    if (!parent.placeholder_state) break
    id = parent.parent_post_id
  }
  return next
}

/** Insert markers before their next surviving sibling without reordering live replies. */
export function restoreReplyPositions(
  results: Results,
  held: Record<string, HeldCommentChange>,
  served: Record<string, Post>,
): Results {
  const orders = Object.values(held).flatMap(change =>
    change.replyOrder ? [change.replyOrder] : [],
  )
  if (!orders.length) return results
  const byId = new Map(results.map(r => [r.id, r]))
  const before = new Map<string, Results>()
  const trailing: Results = []
  for (const order of orders) {
    let pending: Results = []
    for (const id of order) {
      const row = byId.get(id)
      if (!row) continue
      if (!served[id] && (held[id]?.deleted || held[id]?.placeholderParent)) {
        pending.push(row)
        byId.delete(id)
      } else if (pending.length) {
        before.set(id, pending)
        pending = []
      }
    }
    trailing.push(...pending)
  }
  return [
    ...Array.from(byId.values()).flatMap(row => [...(before.get(row.id) ?? []), row]),
    ...trailing,
  ]
}
