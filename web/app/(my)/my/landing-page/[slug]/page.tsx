export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { LandingPageEditor } from '@/components/my/landing-page-editor'
import { LandingPagesUsernameRequired } from '@/components/my/landing-pages-manager-sections'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getMyLandingPage, getMyLandingPageCandidates, getMyLandingPages } from '@/lib/api/server'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.editLandingPage')

interface PageProps {
  params: Promise<{ slug: string }>
}

export default async function LandingPageEditorPage({ params }: PageProps) {
  const { slug } = await params

  const [currentUser, pagesData] = await Promise.all([getCurrentUser(), getMyLandingPages()])

  if (!currentUser) notFound()
  if (!currentUser.username) return <LandingPagesUsernameRequired />

  const pageRow = pagesData.results.find(p => p.slug === slug)
  if (!pageRow) notFound()

  const [pageDetail, candidatesData] = await Promise.all([
    getMyLandingPage(pageRow.id),
    getMyLandingPageCandidates(),
  ])

  return (
    <LandingPageEditor
      key={`${pageDetail.landing_page.user_id}:${pageDetail.landing_page.id}`}
      initialPage={pageDetail.landing_page}
      candidatesData={candidatesData}
      username={currentUser.username}
    />
  )
}
