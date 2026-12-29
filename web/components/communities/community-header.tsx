'use client'

import dynamic from 'next/dynamic'
import { ProxiedImage as Image } from '@/components/shared/proxied-image'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { ProvenanceBadges } from '@/components/provenance/provenance-badges'
import { CommunityProxyBookmarkButton } from './community-proxy-bookmark-button'
import { getPlacementImageUrl } from '@/lib/utils/image-url'
import type { Community, CommunityMember, CommunityMetrics } from '@/types/api-responses'
import { communityHref } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useRejectedJoinFocus } from './join-rejection'
import type JoinButtonComponent from './join-button'
import type MessageModsButtonComponent from './message-mods-button'

const JoinButton = dynamic<Parameters<typeof JoinButtonComponent>[0]>(() => import('./join-button'))
const MessageModsButton = dynamic<Parameters<typeof MessageModsButtonComponent>[0]>(
  () => import('./message-mods-button'),
)

interface CommunityHeaderProps {
  community: Community
  metrics?: CommunityMetrics
  membership?: CommunityMember | null
  hasPendingApplication?: boolean
  hasActiveBan?: boolean
}

export function CommunityHeader({
  community,
  metrics,
  membership,
  hasPendingApplication,
  hasActiveBan,
}: CommunityHeaderProps) {
  const t = useTranslations()
  const { replacement, refresh, pending } = useRejectedJoinFocus()
  const isMember = membership != null && membership.removed_at == null
  const isMod = isMember && (membership.role === 'owner' || membership.role === 'moderator')

  return (
    <div
      className='space-y-4'
      data-pw='community-header'
    >
      {community.banner_image_placement && (
        <div className='relative h-40 w-full overflow-hidden rounded-xl bg-muted lg:h-56'>
          <Image
            src={getPlacementImageUrl(
              community.banner_image_placement.placement_id,
              community.banner_image_placement.placement_revision,
              community.banner_image_placement.image_id,
              { width: 1200 },
            )}
            alt={t('extracted.communities.communityHeader.nameBanner_9c730ecf', {
              name: community.name,
            })}
            fill
            sizes='(max-width: 1200px) 100vw, 1200px'
            unoptimized
            className='object-cover'
          />
        </div>
      )}
      <div className='flex flex-col gap-3'>
        <div className='flex items-start gap-3'>
          {community.profile_image_placement && (
            <div className='relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-muted'>
              <Image
                src={getPlacementImageUrl(
                  community.profile_image_placement.placement_id,
                  community.profile_image_placement.placement_revision,
                  community.profile_image_placement.image_id,
                  { width: 128 },
                )}
                alt={t('extracted.communities.communityHeader.nameProfile_8fa6c108', {
                  name: community.name,
                })}
                fill
                sizes='64px'
                unoptimized
                className='object-cover'
              />
            </div>
          )}
          <div>
            <div className='flex flex-wrap items-center gap-2'>
              <h1
                className='text-2xl font-bold wrap-anywhere'
                data-pw='community-header-name'
              >
                <Link
                  href={communityHref(community)}
                  prefetch={false}
                  className='hover:underline focus-visible:underline'
                >
                  {community.name}
                </Link>
              </h1>
              {community.visibility === 'private' && (
                <Badge variant='secondary'>
                  {t('extracted.communities.communityHeader.private_c63eb672')}
                </Badge>
              )}
              <ProvenanceBadges
                testIdPrefix='community'
                provenance={community.provenance}
                staffProvenance={community.staff_provenance}
                showClient
              />
            </div>
            {metrics && (
              <p
                className='text-sm text-muted-foreground'
                data-pw='community-header-metrics'
              >
                {t('extracted.communities.communityHeader.membercountPostcount_008daebc', {
                  memberCount: t('shared.countLabel.format', {
                    count: metrics.member_count,
                    unit: 'member',
                  }),
                  postCount: t('shared.countLabel.format', {
                    count: metrics.post_count,
                    unit: 'post',
                  }),
                })}
              </p>
            )}
          </div>
        </div>
        <div className='flex flex-wrap gap-2'>
          {community.list_type && (
            <CommunityProxyBookmarkButton
              communityId={community.id}
              kind={community.list_type}
              variant='default'
            />
          )}
          {community.archived_at && (
            <p
              ref={replacement}
              tabIndex={-1}
              className='text-sm text-muted-foreground'
            >
              {t('shared.communityArchive.readOnly')}
            </p>
          )}
          {(!community.archived_at || hasActiveBan) && (
            <JoinButton
              joinFocus={{ replacement, refresh, pending }}
              communitySlug={community.slug}
              visibility={community.visibility}
              membership={membership}
              hasPendingApplication={hasPendingApplication}
              hasActiveBan={hasActiveBan}
            />
          )}
          {isMember && !isMod && <MessageModsButton communitySlug={community.slug} />}
        </div>
      </div>
    </div>
  )
}
