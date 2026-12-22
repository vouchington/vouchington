import {
  COMMUNITY_NEWS_ALL_FILTER,
  CommunityNewsPage,
} from '@/components/communities/community-news-page'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.communityNews')

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function CommunityNewsAllPage(props: PageProps) {
  return CommunityNewsPage({ ...props, filter: COMMUNITY_NEWS_ALL_FILTER })
}
