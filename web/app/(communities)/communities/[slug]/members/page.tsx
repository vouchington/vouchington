export const dynamic = 'force-dynamic'

import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { notFound } from 'next/navigation'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getCommunity, getCommunityMembers } from '@/lib/api/server'
import { CommunityMembersManager } from '@/components/communities/community-members-manager'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import type { Metadata } from 'next'
import { getTranslations } from '@/lib/i18n/get-translations'

interface PageProps {
  params: Promise<{ slug: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const [data, t] = await Promise.all([getCommunity(slug), getTranslations()])
  if (!data || data.has_pending_application) return {}
  return createNoIndexMetadata(
    t('shared.pageTitle.communityMembers', { community: data.community.name }),
  )
}

export default async function CommunityMembersPage({ params }: PageProps) {
  const { slug } = await params
  const [t, communityData] = await Promise.all([getTranslations(), getCommunity(slug)])

  if (!communityData || communityData.has_pending_application) {
    notFound()
  }

  const request = getCommunityMembers(slug)
  const viewer = getCurrentUser()
  observeSectionRequest(request, 'community-members', viewer)
  const currentUser = await viewer

  return (
    <>
      <h1 className='sr-only'>
        {t('extracted.members.page.membersCommunityname_4e563d67', {
          communityName: communityData.community.name,
        })}
      </h1>
      {await renderStreamedSection(!!currentUser, request, t, membersData => (
        <CommunityMembersManager
          community={communityData.community}
          currentUserMembership={communityData.membership}
          data={membersData}
        />
      ))}
    </>
  )
}
