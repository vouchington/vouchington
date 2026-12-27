export const dynamic = 'force-dynamic'

import { requestLoginHref } from '@/lib/auth/request-login-href'
import { notFound, redirect } from 'next/navigation'
import { getCommunity } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { isAdmin, isModerationStaff } from '@/lib/auth/account-type'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'
import { CommunityModerationPanels } from './community-moderation-panels'
import { loadCommunityModerationPanels } from './community-moderation-data'

interface PageProps {
  params: Promise<{ slug: string }>
  searchParams?: Promise<{ reportSort?: string; tab?: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const [currentUser, data, t] = await Promise.all([
    getCurrentUser(),
    getCommunity(slug),
    getTranslations(),
  ])
  // The page 404s for everyone else; their tab title must not name the staff route.
  if (!currentUser || !data || !canViewCommunityModeration(currentUser, data.membership)) return {}
  return createNoIndexMetadata(
    t('shared.pageTitle.communityModeration', { community: data.community.name }),
  )
}

function canViewCommunityModeration(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  membership: { role?: string | null; removed_at?: string | null } | null | undefined,
) {
  const role = membership?.removed_at == null ? membership?.role : null
  return isModerationStaff(user) || role === 'owner' || role === 'moderator'
}

export default async function CommunityModerationPage({ params, searchParams }: PageProps) {
  const { slug } = await params
  const { reportSort: rawReportSort, tab: rawTab } = (await searchParams) ?? {}
  const requestedReportSort = parseCommunityReportSort(rawReportSort)
  const activeTab = parseModQueueTab(rawTab)
  const activeTabIsExplicit = isModQueueTab(rawTab)
  const currentUser = await getCurrentUser()

  if (!currentUser) {
    redirect(await requestLoginHref())
  }

  const communityData = await getCommunity(slug)

  if (!communityData) {
    notFound()
  }

  const { community, membership } = communityData
  if (!canViewCommunityModeration(currentUser, membership)) {
    notFound()
  }

  const isStaff = isModerationStaff(currentUser)
  const isCommunityModerator =
    membership?.removed_at == null &&
    (membership?.role === 'owner' || membership?.role === 'moderator')
  const canManageCommunitySettings = isAdmin(currentUser) || isCommunityModerator
  const reportSort =
    !isStaff && requestedReportSort === 'severity' ? 'created_at_desc' : requestedReportSort
  const [panels, t] = await Promise.all([
    loadCommunityModerationPanels(slug, reportSort, {
      canManageCommunitySettings,
      canManageOwnVacation: isCommunityModerator,
    }),
    getTranslations(),
  ])

  return (
    <CommunityModerationPanels
      community={community}
      currentUserId={currentUser.id}
      isStaff={isStaff}
      canManageCommunitySettings={canManageCommunitySettings}
      reportSort={reportSort}
      activeTab={activeTab}
      activeTabIsExplicit={activeTabIsExplicit}
      panels={panels}
      t={t}
    />
  )
}

function parseCommunityReportSort(value: string | undefined) {
  if (
    value === 'severity' ||
    value === 'most_reported' ||
    value === 'created_at_asc' ||
    value === 'created_at_desc'
  ) {
    return value
  }
  return 'severity'
}

function isModQueueTab(value: string | undefined): value is 'reports' | 'posts' | 'escalated' {
  return value === 'reports' || value === 'posts' || value === 'escalated'
}

function parseModQueueTab(value: string | undefined): 'reports' | 'posts' | 'escalated' {
  return isModQueueTab(value) ? value : 'reports'
}
