import { isOlderCopy } from './comment-changes'
import type { Post } from '@/types/posts'

/** A comment posted here or read from a reply list. */
export interface LoadedComment {
  post: Post
  html: string | null | undefined
  /** The page's copy when this one arrived. A different one since then was read later. */
  over: Post | undefined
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
    // The same version keeps its post, which a held lock is tied to, and takes the newer render.
    else if (!isOlderCopy(copy.post, held.post))
      byId.set(id, { ...held, html: copy.html ?? held.html })
  }
  return [...byId.values()]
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
