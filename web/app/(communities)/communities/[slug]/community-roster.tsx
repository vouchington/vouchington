import { getTranslations } from '@/lib/i18n/get-translations'
import { CommunityModeratorsAside } from '@/components/communities/community-moderators-aside'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { loadRoster, loadStreamingRoster } from './load-community-role-members'

export async function CommunityRoster({
  slug,
  request,
}: {
  slug: string
  request?: ReturnType<typeof loadStreamingRoster>
}) {
  // A signed-out document has no boundary here, so its roster failure must not reach the page.
  const roster = await (request ??
    ((await getCurrentUser()) ? loadRoster(slug) : loadStreamingRoster(slug)))
  if (!roster) {
    const t = await getTranslations()
    return (
      <p
        role='alert'
        className='text-sm text-destructive'
      >
        {t('extracted.app.error.somethingWentWrong_ab827e3f')}
      </p>
    )
  }
  const [owners, moderators] = roster
  return (
    <CommunityModeratorsAside
      owners={owners}
      moderators={moderators}
    />
  )
}
