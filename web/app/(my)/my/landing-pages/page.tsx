export const dynamic = 'force-dynamic'

import { LandingPagesIndex } from '@/components/my/landing-pages-index'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyLandingPages } from '@/lib/api/server'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.my.landingPagesIndex.landingPages_6e8d0e5d',
)

export default async function LandingPagesPage() {
  const [currentUser, pagesData] = await Promise.all([getCurrentUser(), getMyLandingPages()])

  return (
    <LandingPagesIndex
      username={currentUser?.username ?? null}
      initialPages={pagesData.results}
    />
  )
}
