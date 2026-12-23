'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { UserAvatar } from '@/components/shared/user-avatar'
import { RssFeedLink } from '@/components/shared/rss-feed-link'
import { UserAccountBadge } from '@/components/shared/user-account-badge'
import { Button } from '@/components/ui/button'
import { MARKDOWN_CONTENT_FEATURES_UTM } from '@/components/shared/markdown-content-features'
import { IdentityVerifiedBadge } from './identity-verified-badge'
import { BlueskyProfileLink } from './bluesky-profile-link'
import { UserProfileLinks } from './profile-links'
import { UserBioCopy } from './user-bio-copy'
import { getUserLabel } from '@/lib/users/user-helpers'
import { useAuth } from '@/lib/auth/context'
import type { PublicBlueskyAccount } from '@/types/bluesky-account'
import type { User, ProfileLink } from '@/types/user'
import type { UserMetrics } from '@/types/user-metrics'
import { createUserPathname, userHref, userPathSegment } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatCappedCount } from '@/lib/users/format-capped-count'
import { isPlatformAccount } from '@/lib/auth/account-type'
import type { FollowButton as FollowButtonComponent } from '@/components/shared/follow-button'

const FollowButton = dynamic<Parameters<typeof FollowButtonComponent>[0]>(() =>
  import('@/components/shared/follow-button').then(mod => mod.FollowButton),
)

type ProfileCountUnit = 'review' | 'discussion' | 'comment'

interface UserProfileHeaderProps {
  user: Pick<
    User,
    | 'id'
    | 'username'
    | 'profile_image_id'
    | 'profile_image_placement'
    | 'account_type'
    | 'display_account'
    | 'verification_status'
    | 'is_verified_badge_visible'
    | 'verified_display_name'
    | 'lingua_rs_detected_language'
  > & { roles?: readonly string[] }
  metrics?: Pick<UserMetrics, 'count' | 'count_capped' | 'counts_are_minimum'>
  profileLinks?: Array<Pick<ProfileLink, 'id' | 'link_type' | 'url' | 'handle' | 'name'>>
  blueskyAccount?: PublicBlueskyAccount | null
  aboutHtml?: string | null
  isAdmin?: boolean
}

export function UserProfileHeader({
  user,
  metrics,
  profileLinks,
  blueskyAccount,
  aboutHtml,
  isAdmin = false,
}: UserProfileHeaderProps) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const router = useRouter()
  const { currentUser } = useAuth()
  const currentUserId = currentUser?.id
  const displayName = getUserLabel(user, t('shared.user.deletedUser'))
  const canFollow = currentUserId !== user.id
  const profileCountLabel = (
    key: 'reviews' | 'discussions' | 'comments',
    unit: ProfileCountUnit,
  ) => {
    const count = metrics?.count[key] ?? 0
    if (!count) return null
    const formattedCount = formatCappedCount(
      count,
      metrics?.count_capped[key] ?? false,
      uiLocale,
      metrics?.counts_are_minimum,
    )
    return t('shared.countLabel.formatted', { count, formattedCount, unit })
  }
  const summaryItems = [
    profileCountLabel('reviews', 'review'),
    profileCountLabel('discussions', 'discussion'),
    profileCountLabel('comments', 'comment'),
  ].filter(Boolean)

  return (
    <div
      data-pw='user-profile-header'
      className='rounded-lg border bg-card p-4'
    >
      <div className='flex flex-col gap-4 sm:flex-row sm:items-center'>
        <UserAvatar
          profileImagePlacement={user.profile_image_placement}
          username={displayName}
          size='lg'
        />
        <div className='min-w-0'>
          <h1 className='text-3xl font-bold wrap-anywhere'>
            <Link
              href={userHref(user)}
              prefetch={false}
              className='hover:underline focus-visible:underline'
            >
              {displayName}
            </Link>
          </h1>
          <div className='flex flex-wrap items-center gap-1.5'>
            {user.username && (
              <Link
                href={userHref(user)}
                prefetch={false}
                className='inline-flex min-h-7 min-w-0 max-w-full items-center wrap-anywhere text-muted-foreground transition-colors hover:text-foreground'
              >
                {t('extracted.users.userProfileHeader.username_6da31ba5', {
                  username: user.username,
                })}
              </Link>
            )}
            <UserAccountBadge accountType={user.account_type} />
            {user.verification_status === 'verified' && user.is_verified_badge_visible && (
              <IdentityVerifiedBadge />
            )}
          </div>
          {user.verified_display_name && (
            <p className='wrap-anywhere text-sm text-muted-foreground'>
              {user.verified_display_name}
            </p>
          )}
          {blueskyAccount && (
            <BlueskyProfileLink
              account={blueskyAccount}
              t={t}
            />
          )}
          {summaryItems.length > 0 && (
            <p className='mt-2 text-sm text-muted-foreground'>{summaryItems.join(' • ')}</p>
          )}
          <div className='mt-4 flex flex-wrap items-center gap-2'>
            {profileLinks && profileLinks.length > 0 && (
              <UserProfileLinks
                variant='badges'
                links={profileLinks}
                t={t}
              />
            )}
            {user.username && (
              <RssFeedLink href={`/rss/posts?user=${encodeURIComponent(user.username)}`} />
            )}
            {canFollow && (
              <FollowButton
                entityType='user'
                entityId={user.id}
                tooltip={t('extracted.users.userProfileHeader.theyLlBeNotifiedWhenYou_4020b06b')}
                onChange={isFollowing => {
                  if (isFollowing && currentUser && !isPlatformAccount(currentUser)) {
                    router.refresh()
                  }
                }}
              />
            )}
            {isAdmin && (
              <Button
                asChild
                variant='outline'
              >
                <Link
                  data-pw='user-profile-header-admin'
                  href={createUserPathname(encodeURIComponent(userPathSegment(user)), '/admin')}
                  prefetch={false}
                >
                  {t('extracted.users.userProfileHeader.admin_c1c224b0')}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
      {aboutHtml ? (
        <UserBioCopy
          html={aboutHtml}
          detectedLanguage={user.lingua_rs_detected_language}
          className='prose prose-sm mt-4 max-w-none wrap-anywhere dark:prose-invert line-clamp-4 [&_img]:hidden [&_pre]:hidden [&_table]:hidden'
          features={MARKDOWN_CONTENT_FEATURES_UTM}
        />
      ) : null}
    </div>
  )
}
