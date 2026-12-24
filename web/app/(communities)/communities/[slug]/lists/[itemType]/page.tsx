export const dynamic = 'force-dynamic'

import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { notFound } from 'next/navigation'
import {
  getCommunity,
  getCommunityListTopics,
  getCommunityListRssFeeds,
  getCommunityListPosts,
  getCommunityListDomains,
  getCommunityListUrls,
} from '@/lib/api/server'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { CommunityListItemsList } from '@/components/communities/community-list-items-list'
import { AddCommunityListItemForm } from '@/components/communities/add-community-list-item-form'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { communityListItemTypeCatalog } from '@voucha/types/entities/community-list-item-type'
import type { CommunityListPageData } from '@/types/api-responses/community-list-pages'
import type { CommunityListItemType } from '@voucha/types/entities/community'
import type { MessageKey } from '@ts-shared/ui-messages'
import type { Metadata } from 'next'

interface PageProps {
  params: Promise<{ slug: string; itemType: string }>
}

interface ItemTypeConfig {
  apiType: CommunityListItemType
  endpoint: (slug: string) => string
}

const itemTypeConfigs: Record<string, ItemTypeConfig> = Object.fromEntries(
  Object.entries(communityListItemTypeCatalog).map(([itemType, config]) => [
    config.webPathSegment,
    buildItemTypeConfig(itemType as CommunityListItemType),
  ]),
)

const listTitles = {
  topic: 'shared.pageTitle.communityListTopics',
  rss_feed: 'shared.pageTitle.communityListSources',
  post: 'shared.pageTitle.communityListPosts',
  url_hostname: 'shared.pageTitle.communityListDomains',
  url: 'shared.pageTitle.communityListUrls',
} satisfies Record<CommunityListItemType, MessageKey>

function buildItemTypeConfig(apiType: CommunityListItemType): ItemTypeConfig {
  const config = communityListItemTypeCatalog[apiType]
  return {
    apiType,
    endpoint: slug => `/api/v1/communities/${slug}/list-items/${config.apiPathSegment}`,
  }
}

function fetchListData(slug: string, itemType: string): Promise<CommunityListPageData> {
  switch (itemType) {
    case 'topics': {
      return getCommunityListTopics(slug)
    }
    case 'feeds': {
      return getCommunityListRssFeeds(slug)
    }
    case 'posts': {
      return getCommunityListPosts(slug)
    }
    case 'domains': {
      return getCommunityListDomains(slug)
    }
    case 'urls': {
      return getCommunityListUrls(slug)
    }
    default: {
      return notFound()
    }
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, itemType } = await params
  const config = itemTypeConfigs[itemType]
  if (!Object.hasOwn(itemTypeConfigs, itemType) || !config) return {}
  const [data, t] = await Promise.all([getCommunity(slug), getTranslations()])
  if (!data || data.has_pending_application) return {}
  return createNoIndexMetadata(t(listTitles[config.apiType], { community: data.community.name }))
}

export default async function CommunityListItemTypePage({ params }: PageProps) {
  const { slug, itemType } = await params

  const config = itemTypeConfigs[itemType]
  if (!Object.hasOwn(itemTypeConfigs, itemType) || !config) {
    notFound()
  }

  const communityData = await getCommunity(slug)

  if (!communityData || communityData.has_pending_application) {
    notFound()
  }

  const viewer = getCurrentUser()
  const request = fetchListData(slug, itemType)
  observeSectionRequest(request, 'community-list', viewer)
  const [currentUser, t] = await Promise.all([viewer, getTranslations()])

  const { community, membership } = communityData
  const currentUserRole = membership?.removed_at == null ? (membership?.role ?? null) : null
  const isMod = currentUserRole === 'owner' || currentUserRole === 'moderator'

  return (
    <div className='space-y-4'>
      {isMod && currentUser && (
        <AddCommunityListItemForm
          communitySlug={community.slug}
          itemType={config.apiType}
        />
      )}
      {await renderStreamedSection(!!currentUser, request, t, listData => (
        <CommunityListItemsList
          initialData={listData}
          endpoint={config.endpoint(community.slug)}
          itemType={config.apiType}
          communitySlug={community.slug}
          canManage={isMod && !!currentUser}
        />
      ))}
    </div>
  )
}
