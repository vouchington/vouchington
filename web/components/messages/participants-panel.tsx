'use client'

import { requestNavigation } from '@vouchington/react-unsaved-changes'
import { codeLabel } from '@/lib/i18n/code-label'
import * as Sentry from '@sentry/nextjs'
import { UserAvatar } from '@/components/shared/user-avatar'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useParticipantRoster, type ParticipantRosterProps } from './use-participant-roster'
import { MEMBER_ROLE_LABEL_KEYS } from '@/lib/i18n/code-labels/member-role'
import { ParticipantAddForm, ParticipantPolicyControls } from './participant-membership-controls'

export function ParticipantsPanel(props: ParticipantRosterProps) {
  const t = useTranslations()
  const { currentUserId, isOwner } = props
  const {
    participants,
    policy,
    pendingRemoveId,
    setPendingRemoveId,
    updating,
    canAdd,
    existingUserIds,
    handleAddParticipant,
    handleRemoveParticipant,
    handlePolicyChange,
  } = useParticipantRoster(props)

  return (
    <div
      data-pw='participants-panel'
      className='space-y-4 p-4'
    >
      <h2 className='text-sm font-semibold'>
        {t('extracted.messages.participantsPanel.participants_0e27279b')}
      </h2>

      <div className='space-y-2'>
        {participants.map(participant => (
          <div
            key={participant.id}
            data-pw='participant-item'
            className='flex items-center justify-between gap-2'
          >
            <div className='flex min-w-0 items-center gap-2'>
              <UserAvatar
                profileImagePlacement={participant.profile_image_placement}
                username={participant.username ?? ''}
                size='sm'
              />
              <div className='min-w-0'>
                <p className='text-sm wrap-anywhere'>
                  {participant.username
                    ? `@${participant.username}`
                    : t('extracted.messages.participantsPanel.member_7c968fb7')}
                </p>
                <p className='text-xs text-muted-foreground'>
                  {codeLabel(MEMBER_ROLE_LABEL_KEYS, participant.role, t)}
                </p>
              </div>
            </div>
            {isOwner && participant.user_id !== currentUserId ? (
              pendingRemoveId === participant.id ? (
                <div className='flex shrink-0 gap-1'>
                  <Button
                    size='sm'
                    variant='destructive'
                    disabled={updating}
                    data-pw='confirm-remove-participant'
                    onClick={() => {
                      if (participant.user_id) void handleRemoveParticipant(participant.user_id)
                    }}
                  >
                    {t('extracted.messages.participantsPanel.remove_c3812fc4')}
                  </Button>
                  <Button
                    data-pw='participants-panel-cancel-remove'
                    size='sm'
                    variant='outline'
                    onClick={() => setPendingRemoveId(null)}
                  >
                    {t('extracted.messages.participantsPanel.cancel_19766ed6')}
                  </Button>
                </div>
              ) : (
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={updating}
                  data-pw='remove-participant-button'
                  onClick={() => setPendingRemoveId(participant.id)}
                >
                  {t('extracted.messages.participantsPanel.remove_c3812fc4')}
                </Button>
              )
            ) : null}
          </div>
        ))}
      </div>

      {canAdd && (
        <fieldset disabled={updating}>
          <ParticipantAddForm
            existingUserIds={existingUserIds}
            onAdd={handleAddParticipant}
          />
        </fieldset>
      )}

      {isOwner && (
        <ParticipantPolicyControls
          policy={policy}
          updating={updating}
          onPolicyChange={handlePolicyChange}
        />
      )}

      {!isOwner && (
        <Button
          size='sm'
          variant='outline'
          disabled={updating || props.sending}
          data-pw='leave-conversation-button'
          onClick={() =>
            requestNavigation('/messages', () => {
              void handleRemoveParticipant(currentUserId).catch(Sentry.captureException)
            })
          }
        >
          {t('extracted.messages.participantsPanel.leaveConversation_cd3693d4')}
        </Button>
      )}
    </div>
  )
}
