import { notFound } from 'next/navigation'
import { getUserProfile, GET_USER_PROFILE_WITH_BIO } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { createUserPathname } from '@/lib/links/entity-href'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { getUserLabel, isProfileOwner } from '@/lib/users/user-helpers'
import { UserDetailLayout } from './user-detail-layout'
import { isAdmin, isPlatformAccount } from '@/lib/auth/account-type'

interface UserRouteLayoutProps {
  idOrUsername: string
  allowMissingProfile?: boolean
  children: React.ReactNode
}

export async function UserRouteLayout({
  idOrUsername,
  allowMissingProfile = false,
  children,
}: UserRouteLayoutProps) {
  const [profileData, currentUser, t] = await Promise.all([
    getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO),
    getCurrentUser(),
    getTranslations(),
  ])

  if (!profileData) {
    if (allowMissingProfile) return children
    notFound()
  }

  const user = profileData.user
  const isOwner = isProfileOwner(currentUser, user)
  const viewerIsAdmin = isAdmin(currentUser)

  const deletedUserLabel = t('shared.user.deletedUser')
  const displayName = getUserLabel(user, deletedUserLabel)
  const canonicalPath = createUserPathname(user)
  const breadcrumbItems = buildBreadcrumbsForPath(canonicalPath, {
    isAuthenticated: !!currentUser,
    tail: [{ name: displayName, path: canonicalPath }],
  })

  return (
    <>
      {breadcrumbItems.length > 0 && (
        <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
      )}
      <UserDetailLayout
        key={currentUser?.id}
        t={t}
        user={user}
        deletedUserLabel={deletedUserLabel}
        metrics={profileData.user_metrics}
        profileLinks={profileData.profile_links ?? []}
        blueskyAccount={profileData.bluesky_account ?? null}
        aboutHtml={profileData.user_bio_html}
        breadcrumbItems={breadcrumbItems}
        viewer={{ isAdmin: viewerIsAdmin, isOwner }}
        asides={{
          isVisible: currentUser != null && currentUser.id !== user.id,
          canCreateTrustSignal: currentUser != null && !isPlatformAccount(currentUser),
          canManageUserTags:
            currentUser != null && (!isPlatformAccount(currentUser) || viewerIsAdmin),
        }}
      >
        {children}
      </UserDetailLayout>
    </>
  )
}
