import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getReviewDisputes } from '@/lib/api/server/disputes'
import { DisputesClient } from '@/components/disputes/disputes-client'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { getTranslations } from '@/lib/i18n/get-translations'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.disputes.page.myReviewDisputes_50765f73',
)

export default async function MyDisputesPage() {
  const [t, data] = await Promise.all([
    getTranslations(),
    getReviewDisputes({ searchParams: { limit: 50, mine: true } }),
  ])

  return (
    <div className='space-y-4'>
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
  )
}
