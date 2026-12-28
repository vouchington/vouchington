import { isOlderCopy, type HeldCommentChange } from './comment-changes'
import type { Post } from '@/types/posts'

/** A comment posted here or read from a reply list. */
export interface LoadedComment {
  post: Post
  html: string | null | undefined
  /** The page's copy when this one was requested or posted. A different one counts as read later. */
  over: Post | undefined
}

/** A deleted reply can also be in the expanded replies. Give it just one position. */
export function localCommentCopies(
  loaded: LoadedComment[],
  held: Record<string, HeldCommentChange>,
  served: Record<string, Post>,
) {
  const byId = new Map(loaded.map(copy => [copy.post.id, copy]))
  for (const { deleted, placeholderParent } of Object.values(held)) {
    if (deleted) byId.set(deleted.id, { post: deleted, html: null, over: undefined })
    else if (
      placeholderParent &&
      !served[placeholderParent.id] &&
      !byId.has(placeholderParent.id)
    ) {
      byId.set(placeholderParent.id, { post: placeholderParent, html: null, over: undefined })
    }
  }
  return byId
}

export function addLoadedComments(
  loaded: LoadedComment[],
  incoming: LoadedComment[],
): LoadedComment[] {
  const byId = new Map(loaded.map(copy => [copy.post.id, copy]))
  for (const copy of incoming) {
    const { id } = copy.post
    const held = byId.get(id)
    if (!held || isOlderCopy(held.post, copy.post)) byId.set(id, copy)
    // The same version can differ in lock state, which does not move `updated_at`.
    else if (!isOlderCopy(copy.post, held.post))
      byId.set(id, { ...copy, html: copy.html ?? held.html })
  }
  return [...byId.values()]
}

/** Keep the server render if a reply list arrived before the preview. */
export function applyReplyPreview(loaded: LoadedComment[], id: string, html: string) {
  return loaded.map(copy =>
    copy.post.id === id && copy.html === undefined ? { ...copy, html } : copy,
  )
}

/** The newer of the page's copy and the loaded one; for one version, the one read later. */
export function newestCommentCopy(
  served: Post | undefined,
  servedHtml: string | null | undefined,
  loaded: LoadedComment | undefined,
): { post: Post; html: string | null } | undefined {
  const isLoadedNewer =
    loaded &&
    (!served ||
      isOlderCopy(served, loaded.post) ||
      (served === loaded.over && !isOlderCopy(loaded.post, served)))
  if (isLoadedNewer) return { post: loaded.post, html: loaded.html ?? servedHtml ?? null }
  return served && { post: served, html: servedHtml ?? loaded?.html ?? null }
}
