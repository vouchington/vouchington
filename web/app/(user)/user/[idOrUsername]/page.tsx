import { EntityViewTracker } from '@/components/shared/entity-view-tracker'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import type { Metadata } from 'next'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { MARKDOWN_CONTENT_FEATURES_RICH } from '@/components/shared/markdown-content-features'
import { UserBioCopy } from '@/components/users/user-bio-copy'
import { getUserProfile, GET_USER_PROFILE_WITH_BIO } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { createUserPathname } from '@/lib/links/entity-href'
import { createNoIndexMetadata, createPageMetadata } from '@/lib/seo/metadata'
import { createProfilePageSchema } from '@/lib/seo/profile-page-schema'
import { resolveProfileLinkUrls } from '@/lib/users/profile-link-href'
import { getUserLabel, isProfileOwner } from '@/lib/users/user-helpers'
import { getTranslations } from '@/lib/i18n/get-translations'
import { buildPlacementImagePath } from '@/lib/utils/image-url'

interface PageProps {
  params: Promise<{ idOrUsername: string }>
}

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { idOrUsername } = await params

  const profileData = await getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO)
  if (!profileData) {
    return createNoIndexMetadata()
  }
  const user = profileData.user
  const t = await getTranslations()

  const displayName = getUserLabel(user, t('shared.user.deletedUser'))
  const hasDistinctDisplayName =
    user.username && user.display_account?.name && user.display_account.name !== user.username
  const title = hasDistinctDisplayName ? `${displayName} (@${user.username})` : displayName
  const shared = {
    title,
    description: `Profile of ${displayName}`,
    path: createUserPathname(user),
    imagePath: buildPlacementImagePath(user.profile_image_placement),
  }
  if (!profileData.is_search_indexable) return createUnlistedProfileMetadata(shared)

  return createPageMetadata({
    ...shared,
    ...(user.username ? { rssUrl: `/rss/posts?user=${encodeURIComponent(user.username)}` } : {}),
  })
}

/**
 * `noindex` with no canonical, `og:url` or discovery alternates, keeping the profile's share card.
 * Next.js inherits any of these the page omits from the root layout, which describes the homepage.
 */
function createUnlistedProfileMetadata(shared: Parameters<typeof createPageMetadata>[0]): Metadata {
  const { openGraph, twitter } = createPageMetadata(shared)
  return {
    ...createNoIndexMetadata(shared.title),
    description: shared.description,
    alternates: { canonical: null },
    openGraph: { ...openGraph, url: undefined },
    twitter,
  }
}

export default async function UserProfilePage({ params }: PageProps) {
  const t = await getTranslations()
  const { idOrUsername } = await params

  const [profileData, currentUser] = await Promise.all([
    getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO),
    getCurrentUser(),
  ])

  if (!profileData) {
    notFound()
  }
  const user = profileData.user
  const userLabel = getUserLabel(user, t('shared.user.deletedUser'))

  const canonicalPath = createUserPathname(user)
  const profileImagePath = buildPlacementImagePath(user.profile_image_placement)
  const sameAs = resolveProfileLinkUrls(profileData.profile_links ?? [])

  const isOwner = isProfileOwner(currentUser, user)

  return (
    <>
      <EntityViewTracker
        kind='user'
        id={user.id}
      />
      {user.username && profileData.is_search_indexable ? (
        <AnonymousStructuredDataScript
          data={createProfilePageSchema({
            username: user.username,
            displayName: userLabel,
            path: canonicalPath,
            identifier: user.id,
            imagePath: profileImagePath,
            sameAs,
          })}
        />
      ) : null}
      {profileData.user_bio_html ? (
        <UserBioCopy
          html={profileData.user_bio_html}
          detectedLanguage={user.lingua_rs_detected_language}
          features={MARKDOWN_CONTENT_FEATURES_RICH}
        />
      ) : isOwner ? (
        <p className='text-sm text-muted-foreground'>
          {t('extracted.idorusername.page.addAn_0452bee2')}{' '}
          <Link
            href='/my/profile'
            prefetch={false}
            className='underline underline-offset-4 hover:text-foreground'
          >
            {t('extracted.idorusername.page.aboutMe_0bf7f38a')}
          </Link>{' '}
          {t('extracted.idorusername.page.toYourProfile_97b02f09')}
        </p>
      ) : null}
    </>
  )
}
