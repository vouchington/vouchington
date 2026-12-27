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
  deleted?: Post
  replyOrder?: string[]
  placeholderParent?: Post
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

/** A refreshed page can omit a deleted leaf. Keep only its place in this thread. */
function deletedPlaceholder(post: Post): Post {
  return {
    id: post.id,
    post_type: 'comment',
    title: '',
    markdown: '',
    parent_post_id: post.parent_post_id ?? null,
    root_post_id: post.root_post_id,
    created_by_id: null,
    created_by: null,
    created_at: post.created_at,
    updated_at: post.updated_at,
    deleted_at: new Date().toISOString(),
    deleted_by_id: null,
    archived_at: null,
    archived_by_id: null,
    broadcast: post.broadcast,
    privacy: post.privacy,
    is_anonymous: false,
    community_id: post.community_id,
    clearance_status: 'pending',
    placeholder_state: 'deleted',
  }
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
      return { deleted: deletedPlaceholder(shown), replyOrder: held.replyOrder }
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
  { edit, deleted, lock }: HeldCommentChange,
): { post: Post; html: string | null } {
  if (deleted) return { post: deleted, html: null }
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
