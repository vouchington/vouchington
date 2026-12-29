'use client'

import Link from 'next/link'
import { ProxiedImage as Image } from '@/components/shared/proxied-image'
import dynamic from 'next/dynamic'
import { Badge } from '@/components/ui/badge'
import { HoverableCard } from '@/components/shared/hoverable-card'
import { getPlacementImageUrl } from '@/lib/utils/image-url'
import { communityHref } from '@/lib/links/entity-href'
import type { Community, CommunityMember, CommunityMetrics } from '@/types/api-responses'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ProvenanceBadges } from '@/components/provenance/provenance-badges'
import { CommunityAboutCopy } from './community-about-copy'
import { useRejectedJoinFocus } from './join-rejection'
import type JoinButtonComponent from './join-button'

const JoinButton = dynamic<Parameters<typeof JoinButtonComponent>[0]>(() => import('./join-button'))

interface CommunityCardProps {
  refreshDirectory?: () => Promise<void>
  community: Pick<
    Community,
    | 'slug'
    | 'name'
    | 'visibility'
    | 'archived_at'
    | 'markdown'
    | 'default_language'
    | 'lingua_rs_detected_language'
    | 'profile_image_id'
    | 'profile_image_placement'
    | 'provenance'
    | 'staff_provenance'
  >
  metrics?: Pick<CommunityMetrics, 'member_count' | 'post_count' | 'list_item_count'>
  membership?: Pick<CommunityMember, 'role' | 'removed_at'> | null
  hasPendingApplication?: boolean
  hasActiveBan?: boolean
  hideJoinButton?: boolean
}

export function CommunityCard({
  refreshDirectory,
  community,
  metrics,
  membership,
  hasPendingApplication,
  hasActiveBan,
  hideJoinButton = false,
}: CommunityCardProps) {
  const t = useTranslations()
  const { replacement, refresh, pending } = useRejectedJoinFocus(refreshDirectory)
  const isMember = membership != null && membership.removed_at == null

  const metricsParts: string[] = []
  if (metrics) {
    metricsParts.push(
      t('shared.countLabel.format', { count: metrics.member_count, unit: 'member' }),
    )
    metricsParts.push(t('shared.countLabel.format', { count: metrics.post_count, unit: 'post' }))
    if (metrics.list_item_count > 0) {
      metricsParts.push(
        t('shared.countLabel.format', { count: metrics.list_item_count, unit: 'listItem' }),
      )
    }
  }

  return (
    <HoverableCard data-pw='community-card'>
      <div className='flex items-start justify-between gap-3'>
        <div className='min-w-0 flex-1'>
          <div className='flex flex-wrap items-center gap-2'>
            <Link
              href={communityHref(community)}
              prefetch={false}
              data-shortcut-item=''
              className='truncate text-base font-semibold hover:underline'
              // oxlint-disable-next-line no-mistakes/playwright-literals -- dynamic identifier from row data
              data-pw={`community-card-link-${community.slug}`}
            >
              {community.name}
            </Link>
            {community.visibility === 'private' && (
              <Badge variant='secondary'>
                {t('extracted.communities.communityCard.private_c63eb672')}
              </Badge>
            )}
            {isMember && (
              <Badge
                variant='outline'
                data-pw='community-card-joined-badge'
              >
                {t('extracted.communities.communityCard.joined_69318b0c')}
              </Badge>
            )}
            <ProvenanceBadges
              testIdPrefix='community'
              provenance={community.provenance}
              staffProvenance={community.staff_provenance}
            />
          </div>
          <CommunityAboutCopy
            markdown={community.markdown}
            defaultLanguage={community.default_language}
            detectedLanguage={community.lingua_rs_detected_language}
            className='mt-1 line-clamp-2 text-sm text-muted-foreground'
          />
          {community.archived_at && (
            <p
              ref={replacement}
              tabIndex={-1}
              className='mt-1 text-sm text-muted-foreground'
            >
              {t('shared.communityArchive.readOnly')}
            </p>
          )}
          {metricsParts.length > 0 && (
            <p className='mt-1 text-sm text-muted-foreground'>{metricsParts.join(' · ')}</p>
          )}
        </div>
        <div className='flex shrink-0 flex-col items-end gap-2'>
          {community.profile_image_placement && (
            <Image
              src={getPlacementImageUrl(
                community.profile_image_placement.placement_id,
                community.profile_image_placement.placement_revision,
                community.profile_image_placement.image_id,
                { width: 80 },
              )}
              alt={t('shared.communityIcon', { name: community.name })}
              width={40}
              height={40}
              unoptimized
              className='rounded-md object-cover'
            />
          )}
          {!hideJoinButton && !community.archived_at && (
            <JoinButton
              joinFocus={{ replacement, refresh, pending }}
              communitySlug={community.slug}
              visibility={community.visibility}
              membership={membership}
              hasPendingApplication={hasPendingApplication}
              hasActiveBan={hasActiveBan}
            />
          )}
        </div>
      </div>
    </HoverableCard>
  )
}
