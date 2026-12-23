export const dynamic = 'force-dynamic'

import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getMyReferralClicks } from '@/lib/api/server'
import { ReferralClicksPage } from '@/components/my/referral-clicks-page'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.my.referralClicksPage.referrals_76ffc344',
)

export default async function MyReferralsPage() {
  const data = await getMyReferralClicks()
  return <ReferralClicksPage initialData={data} />
}
