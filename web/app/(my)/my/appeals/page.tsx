import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getModerationAppeals } from '@/lib/api/server/appeals'
import { AppealsClient } from '@/components/appeals/appeals-client'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.appeals.page.myAppeals_1e44b863',
)

export default async function MyAppealsPage() {
  const request = getModerationAppeals({ searchParams: { limit: 50, mine: true } })
  const viewer = getCurrentUser()
  observeSectionRequest(request, 'my/appeals', viewer)
  const [t, currentUser] = await Promise.all([getTranslations(), viewer])

  return (
    <>
      <Breadcrumbs
        items={buildBreadcrumbsForPath('/my/appeals', {
          isAuthenticated: !!currentUser,
          tail: [{ name: t('extracted.appeals.page.myAppeals_1e44b863'), path: '/my/appeals' }],
        })}
      />
      <div className='mt-4 space-y-4'>
        <SettingsPageHeader
          title={t('extracted.appeals.page.myAppeals_1e44b863')}
          description={t('extracted.appeals.page.trackAppealsYouHaveFiledAgainst_2c3d4e5f')}
        />
        {await renderStreamedSection(
          !!currentUser,
          request,
          t,
          data => (
            <AppealsClient
              viewerTier='member'
              data={data}
              mine
            />
          ),
          null,
        )}
      </div>
    </>
  )
}
