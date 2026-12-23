export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { createCommunityPathname } from '@/lib/links/entity-href'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.communityLists')

interface PageProps {
  params: Promise<{ slug: string }>
}

export default async function CommunityListsPage({ params }: PageProps) {
  const { slug } = await params
  redirect(createCommunityPathname(slug, '/lists/topics'))
}
