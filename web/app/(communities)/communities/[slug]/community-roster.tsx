import { getTranslations } from '@/lib/i18n/get-translations'
import { CommunityModeratorsAside } from '@/components/communities/community-moderators-aside'
import { loadRoster, type loadStreamingRoster } from './load-community-role-members'

export async function CommunityRoster({
  slug,
  request,
}: {
  slug: string
  request?: ReturnType<typeof loadStreamingRoster>
}) {
  const roster = await (request ?? loadRoster(slug))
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
