import type { Post } from '@/types/posts'

/** A change the viewer saved from a comment on this page. */
export type CommentChange =
  | { kind: 'edited'; post: Post }
  | { kind: 'deleted' }
  | { kind: 'lock'; isLocked: boolean }
  | { kind: 'saved'; isSaved: boolean }
  | { kind: 'saving'; isSaving: boolean }

/** Everything the viewer changed on one comment, laid over whichever server copy is shown. */
export interface HeldCommentChange {
  edit?: { post: Post; html: string | null }
  deletedAt?: string
  /** No version: held until its copy is read again; an unlock also outlasts the lifted lock. */
  lock?: { lockedAt: string | null; over: Post }
  /** A list leaves out what is not saved, so a later read cannot show an unsave: it stays held. */
  isSaved?: boolean
  isSaving?: boolean
}

/** `updated_at` moves with an edit and a delete, never with a lock. */
export function isOlderCopy(post: Post, than: Post) {
  return Date.parse(post.updated_at) < Date.parse(than.updated_at)
}

export function holdCommentChange(
  held: HeldCommentChange,
  change: CommentChange,
  shown: Post,
): HeldCommentChange {
  switch (change.kind) {
    case 'edited':
      // An earlier save can answer after a later one.
      if (held.edit && isOlderCopy(change.post, held.edit.post)) return held
      return { ...held, edit: { post: change.post, html: null } }
    case 'deleted':
      return { ...held, deletedAt: new Date().toISOString() }
    case 'lock': {
      const lockedAt = change.isLocked ? new Date().toISOString() : null
      return { ...held, lock: { lockedAt, over: shown } }
    }
    case 'saved':
      return { ...held, isSaved: change.isSaved }
    case 'saving':
      return { ...held, isSaving: change.isSaving }
  }
}

export function applyCommentChange(
  server: Post,
  serverHtml: string | null,
  { edit, deletedAt, lock }: HeldCommentChange,
): { post: Post; html: string | null } {
  let post = server
  let html = serverHtml
  // A copy newer than the edit already has it, or something saved after it.
  if (edit && !isOlderCopy(edit.post, server)) {
    post = {
      ...server,
      ...edit.post,
      locked_at: server.locked_at ?? null,
      locked_by_id: server.locked_by_id ?? null,
    }
    html = edit.html
  }
  // Nothing restores a deleted comment, so this needs no comparison.
  if (deletedAt) post = { ...post, deleted_at: deletedAt, created_by: null }
  // A lifted lock never returns with the same time, so a copy that has it predates the unlock.
  const isLifted = lock?.lockedAt === null && !!server.locked_at
  if (lock && (server === lock.over || (isLifted && server.locked_at === lock.over.locked_at))) {
    post = { ...post, locked_at: lock.lockedAt }
  }
  return { post, html }
}

/** A later save may replace the edit while its preview is in flight. */
export function applyEditPreview(
  held: Record<string, HeldCommentChange>,
  id: string,
  post: Post,
  html: string,
) {
  const edit = held[id]?.edit
  if (edit?.post !== post) return held
  return { ...held, [id]: { ...held[id], edit: { ...edit, html } } }
}

export function applyHeldSaves(
  bookmarks: Record<string, Record<string, boolean>>,
  held: Record<string, HeldCommentChange>,
) {
  const shown = { ...bookmarks }
  for (const [id, { isSaved }] of Object.entries(held)) {
    if (isSaved !== undefined) shown[id] = { ...shown[id], save: isSaved }
  }
  return shown
}
