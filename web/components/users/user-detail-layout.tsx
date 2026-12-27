import { ProfileBlockProvider } from './profile-block-provider'
import { renderUserAsides, type UserDetailAsides } from './render-user-asides'
import type { Translator } from '@ts-shared/ui-messages'
import dynamic from 'next/dynamic'
import type { PublicBlueskyAccount } from '@/types/bluesky-account'
import type { User, ProfileLink } from '@/types/user'
import type { UserMetrics } from '@/types/user-metrics'
import type { BreadcrumbNavItem } from '@/lib/seo/structured-data-breadcrumbs'
import { getUserLabel } from '@/lib/users/user-helpers'
import { userPathSegment } from '@/lib/links/entity-href'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { UserProfileHeader } from './user-profile-header'
import { UserProfileTabs } from './user-profile-tabs'
import { PageWithAside } from '@/components/page-with-aside'
import { ShareLandingPageBanner } from './share-landing-page-banner'
import type { UserActionsAside as UserActionsAsideComponent } from './user-actions-aside'

const UserActionsAside = dynamic<Parameters<typeof UserActionsAsideComponent>[0]>(() =>
  import('./user-actions-aside').then(m => ({ default: m.UserActionsAside })),
)

interface UserDetailLayoutProps {
  t: Translator
  user: User
  deletedUserLabel: string
  metrics?: UserMetrics
  profileLinks: ProfileLink[]
  blueskyAccount: PublicBlueskyAccount | null
  aboutHtml?: string | null
  breadcrumbItems: BreadcrumbNavItem[]
  viewer: UserDetailViewer
  asides: UserDetailAsides
  children: React.ReactNode
}

interface UserDetailViewer {
  isAdmin: boolean
  isOwner: boolean
}

export function UserDetailLayout({
  t,
  user,
  deletedUserLabel,
  metrics,
  profileLinks,
  blueskyAccount,
  aboutHtml,
  breadcrumbItems,
  viewer,
  asides,
  children,
}: UserDetailLayoutProps) {
  const usernameOrId = userPathSegment(user)
  const displayName = getUserLabel(user, deletedUserLabel)

  return (
    <ProfileBlockProvider
      key={user.id}
      userId={user.id}
    >
      <PageWithAside
        aside={
          <>
            {viewer.isOwner && user.username ? (
              <ShareLandingPageBanner username={user.username} />
            ) : null}
            {asides.isVisible && <UserActionsAside userId={user.id} />}
            {renderUserAsides(user.id, displayName, asides, viewer.isOwner, t)}
          </>
        }
      >
        <div className='space-y-4'>
          <Breadcrumbs items={breadcrumbItems} />
          <UserProfileHeader
            user={user}
            metrics={metrics}
            profileLinks={profileLinks}
            blueskyAccount={blueskyAccount}
            aboutHtml={aboutHtml}
            isAdmin={viewer.isAdmin}
          />
          <UserProfileTabs
            usernameOrId={usernameOrId}
            metrics={metrics}
          />
          <div>{children}</div>
        </div>
      </PageWithAside>
    </ProfileBlockProvider>
  )
}
