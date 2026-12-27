'use client'

import { useContext, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { EntityBookmarkButton } from '@/components/shared/entity-bookmark-button'
import { EmptyState } from '@/components/shared/empty-state'
import { useTranslations } from '@/lib/i18n/use-translations'

import { ProfileBlockContext } from './profile-block-context'

export function ProfilePostsVisibility({ children }: { children: ReactNode }) {
  const profile = useContext(ProfileBlockContext)
  const t = useTranslations()
  const router = useRouter()
  if (!profile?.blocked) return children
  return (
    <EmptyState
      title={t('shared.user.profilePosts.blocked')}
      description={t('shared.user.profilePosts.hidden')}
      icon='message-square'
    >
      <EntityBookmarkButton
        entityType='user'
        entityId={profile.userId}
        preset='block'
        initialActive
        activeLabel={t('shared.user.profilePosts.unblock')}
        onChange={active => {
          profile.setBlocked(active)
          router.refresh()
        }}
      />
    </EmptyState>
  )
}
