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
  // An explicit null stops the root layout's canonical from being inherited.
  if (!profileData.is_search_indexable) {
    return { ...createNoIndexMetadata(title), alternates: { canonical: null } }
  }

  return createPageMetadata({
    title,
    description: `Profile of ${displayName}`,
    path: createUserPathname(user),
    imagePath: buildPlacementImagePath(user.profile_image_placement),
    ...(user.username ? { rssUrl: `/rss/posts?user=${encodeURIComponent(user.username)}` } : {}),
  })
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
