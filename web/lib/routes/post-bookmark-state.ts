import type { getPost } from '@/lib/api/server'

export function postBookmarkState(response: NonNullable<Awaited<ReturnType<typeof getPost>>>) {
  const bookmark = response.bookmarks?.[response.post.id]
  return {
    initialSubscribed: bookmark?.subscribe === true,
    initialSaved: bookmark?.save === true,
    initialHidden: bookmark?.hide === true,
    initialRead: bookmark?.read === true,
  }
}
