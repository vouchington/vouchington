import type { PrivateUser } from './types.mts'

/** Administrators and the author see who wrote an anonymous post. Everyone else does not. */
export function canViewAnonymousAuthor(
  post: { created_by_id?: string | null },
  currentUser?: PrivateUser | null,
): boolean {
  if (currentUser?.roles.includes('administrator')) return true
  return currentUser?.id === post.created_by_id
}
