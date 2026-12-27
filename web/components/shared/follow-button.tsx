'use client'

import { SignedOutFollowLink } from './signed-out-follow-link'
import { useAuth } from '@/lib/auth/context'
import { EntityBookmarkButton } from './entity-bookmark-button'
import { useTranslations } from '@/lib/i18n/use-translations'

interface FollowButtonProps {
  entityType: string
  entityId: string
  isFollowing?: boolean
  tooltip?: string
  currentUserId?: string | null
  'data-pw'?: string
  inactiveLabel?: string
  activeLabel?: string
  onChange?: (isActive: boolean) => void
}

export function FollowButton({
  entityType,
  entityId,
  isFollowing,
  tooltip,
  currentUserId,
  'data-pw': dataPw = 'follow-button',
  inactiveLabel,
  activeLabel,
  onChange,
}: FollowButtonProps) {
  const t = useTranslations()
  const { currentUser, isAuthenticated } = useAuth()
  if (entityType === 'user' && (currentUserId ?? currentUser?.id) === entityId) {
    return null
  }

  if (!isAuthenticated) {
    return <SignedOutFollowLink inactiveLabel={inactiveLabel} />
  }

  const resolvedInactiveLabel = inactiveLabel ?? t('extracted.shared.followButton.follow_641d1ef6')
  const resolvedActiveLabel = activeLabel ?? t('extracted.shared.followButton.following_344b4271')

  return (
    <EntityBookmarkButton
      entityType={entityType}
      entityId={entityId}
      predicate='follow'
      activeLabel={resolvedActiveLabel}
      inactiveLabel={resolvedInactiveLabel}
      errorLabel={t('shared.follow.errorLabel')}
      initialActive={isFollowing}
      tooltip={tooltip}
      data-pw={dataPw}
      onChange={onChange}
    />
  )
}
