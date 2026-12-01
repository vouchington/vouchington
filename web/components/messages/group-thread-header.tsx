'use client'

import { UserAvatar } from '@/components/shared/user-avatar'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { DirectMessageParticipant } from '@/types/messages'
import { getGroupConversationLabel } from './group-conversation-label'

interface Props {
  participants: DirectMessageParticipant[]
  currentUserId: string
}

export function GroupThreadHeader({ participants, currentUserId }: Props) {
  const t = useTranslations()
  const others = participants.filter(p => p.user_id !== currentUserId)
  const displayed = others.slice(0, 3)
  const label =
    others.length === 0
      ? t('extracted.messages.groupThreadHeader.conversation')
      : getGroupConversationLabel(others)

  return (
    <div
      data-pw='group-thread-header'
      className='flex items-center gap-2 border-b pb-3'
    >
      {displayed.length > 0 && (
        <div className='flex -space-x-2'>
          {displayed.map(p => (
            <UserAvatar
              key={p.id}
              profileImagePlacement={p.profile_image_placement}
              username={p.username ?? ''}
              size='sm'
            />
          ))}
        </div>
      )}
      <h1 className='min-w-0 text-base font-semibold'>{label}</h1>
    </div>
  )
}
