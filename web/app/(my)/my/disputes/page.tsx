import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getReviewDisputes } from '@/lib/api/server/disputes'
import { DisputesClient } from '@/components/disputes/disputes-client'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.disputes.page.myReviewDisputes_50765f73',
)

export default async function MyDisputesPage() {
  const [t, data, currentUser] = await Promise.all([
    getTranslations(),
    getReviewDisputes({ searchParams: { limit: 50, mine: true } }),
    getCurrentUser(),
  ])

  return (
    <>
      <Breadcrumbs
        items={buildBreadcrumbsForPath('/my/disputes', {
          isAuthenticated: !!currentUser,
          tail: [
            { name: t('extracted.disputes.disputeForm.myDisputes_5f61fead'), path: '/my/disputes' },
          ],
        })}
      />
      <div className='mt-4 space-y-4'>
        <SettingsPageHeader
          title={t('extracted.disputes.page.myReviewDisputes_50765f73')}
          description={t('extracted.disputes.page.trackDisputesYouHaveFiledAs_2d3e4f5a')}
        />
        <DisputesClient
          viewerTier='member'
          data={data}
          mine
        />
      </div>
    </>
  )
}
