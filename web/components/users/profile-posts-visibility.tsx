'use client'

import { useContext, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { EntityBookmarkButton } from '@/components/shared/entity-bookmark-button'
import { EmptyState } from '@/components/shared/empty-state'
import { useTranslations } from '@/lib/i18n/use-translations'

import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { ProfileBlockContext } from './profile-block-context'

export function ProfilePostsVisibility({ children }: { children: ReactNode }) {
  const profile = useContext(ProfileBlockContext)
  const t = useTranslations()
  const router = useRouter()
  const [restoreFocus, setRestoreFocus] = useState(false)
  if (!profile?.blocked) {
    if (!restoreFocus) return children
    return (
      <section
        aria-label={t('extracted.users.userProfileTabsConfig.posts_a80811cf')}
        tabIndex={-1}
        ref={focusIfLost}
      >
        {children}
      </section>
    )
  }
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
          setRestoreFocus(!active)
          profile.setBlocked(active)
          router.refresh()
        }}
      />
    </EmptyState>
  )
}
