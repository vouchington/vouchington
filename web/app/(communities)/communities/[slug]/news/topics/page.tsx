import {
  COMMUNITY_NEWS_TOPICS_FILTER,
  CommunityNewsPage,
} from '@/components/communities/community-news-page'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata('shared.pageTitle.communityTopicNews')

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function CommunityNewsTopicsPage(props: PageProps) {
  return CommunityNewsPage({ ...props, filter: COMMUNITY_NEWS_TOPICS_FILTER })
}
