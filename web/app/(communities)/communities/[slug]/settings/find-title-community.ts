import { getCommunity } from '@/lib/api/server'
import { isModerationStaff } from '@/lib/auth/account-type'
import { getCurrentUser } from '@/lib/auth/get-current-user'

interface Viewer {
  /** Null for someone who is not a member, or no longer one. */
  role: string | null
  isSiteStaff: boolean
}

/**
 * The community to name in the tab title of a settings page. Null for someone who gets a 404 there,
 * so the tab does not name a page that they cannot open. `canView` repeats the access rule of the page.
 */
export async function findTitleCommunity(
  slug: string,
  canView: (viewer: Viewer) => boolean | Promise<boolean>,
) {
  const [currentUser, data] = await Promise.all([getCurrentUser(), getCommunity(slug)])
  if (!currentUser || !data) return null
  const { community, membership } = data
  const role = membership?.removed_at == null ? (membership?.role ?? null) : null
  return (await canView({ role, isSiteStaff: isModerationStaff(currentUser) })) ? community : null
}

export function runsCommunity({ role }: Pick<Viewer, 'role'>): boolean {
  return role === 'owner' || role === 'moderator'
}
