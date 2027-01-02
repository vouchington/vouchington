import { notFound } from 'next/navigation'
import { logger } from '@ts-shared/utils/logger'
import type { Metadata } from 'next'
import {
  GET_USER_PROFILE_WITH_BIO,
  getUserPreservationHoldState,
  getUserProfile,
} from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getAdminLandingPagesForUser } from '@/lib/api/server/admin-landing-pages'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { UserAdminPanel } from './user-admin-panel'
import { MembershipRefundPanel } from './membership-refund-panel'
import { LandingPageAnalyticsCard } from './landing-page-analytics-card'
import { DeletedUserPreservationHoldPanel } from './deleted-user-preservation-hold-panel'
import { isUUID } from '@ts-shared/utils/validation-core'

interface PageProps {
  params: Promise<{ idOrUsername: string }>
}

export const dynamic = 'force-dynamic'

async function canRenderUserAdmin(idOrUsername: string): Promise<boolean> {
  const currentUser = await getCurrentUser()
  const isAdmin = currentUser?.roles.includes('administrator') ?? false
  if (!currentUser || !isAdmin) return false
  const profileData = await getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO)
  if (profileData) return true
  if (!isUUID(idOrUsername)) return false
  const holdState = await getUserPreservationHoldState(idOrUsername)
  return Boolean(holdState?.account_deleted_at)
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { idOrUsername } = await params
  if (!(await canRenderUserAdmin(idOrUsername))) return {}
  return createNoIndexMetadata('User Admin')
}

export default async function UserAdminPage({ params }: PageProps) {
  const currentUser = await getCurrentUser()
  const isAdmin = currentUser?.roles.includes('administrator') ?? false

  if (!currentUser || !isAdmin) {
    notFound()
  }

  const { idOrUsername } = await params
  const profileData = await getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO)
  if (!profileData) {
    if (!isUUID(idOrUsername)) notFound()
    const holdState = await getUserPreservationHoldState(idOrUsername)
    if (!holdState?.account_deleted_at) notFound()
    return (
      <DeletedUserPreservationHoldPanel
        key={idOrUsername}
        userId={idOrUsername}
      />
    )
  }

  let landingPagesData: Awaited<ReturnType<typeof getAdminLandingPagesForUser>> = null
  let showLandingPageAnalytics = false
  if (isAdmin) {
    try {
      landingPagesData = await getAdminLandingPagesForUser(profileData.user.id)
      showLandingPageAnalytics = landingPagesData !== null
    } catch (err) {
      logger.error('Failed to load admin landing pages', { err })
    }
  }

  return (
    <div
      key={profileData.user.id}
      className='space-y-6'
    >
      {isAdmin && <UserAdminPanel user={profileData.user} />}
      {showLandingPageAnalytics && profileData.user.username && (
        <LandingPageAnalyticsCard
          username={profileData.user.username}
          landingPages={landingPagesData?.results ?? []}
        />
      )}
      <MembershipRefundPanel
        actorUserId={currentUser.id}
        userId={profileData.user.id}
      />
    </div>
  )
}
