import type { ReactNode } from 'react'
import type { Translator } from '@ts-shared/ui-messages'
import { UserLink } from '@/components/users/user-link'
import type { HouseholdInvitation } from '@/types/household-invitations'

const INVITEE_SLOT = '\uE000invitee\uE001'
const INVITER_SLOT = '\uE000inviter\uE001'
const OWNER_SLOT = '\uE000owner\uE001'

function renderInvitationMessage(
  message: string,
  users: Record<string, HouseholdInvitation['invited_user']>,
  fallback: string,
): ReactNode[] {
  const slots = new RegExp(`(${[INVITEE_SLOT, INVITER_SLOT, OWNER_SLOT].join('|')})`, 'g')
  return message.split(slots).map(part => {
    const user = users[part]
    if (!user) return part
    return user.username ? (
      <UserLink
        data-pw='household-invitation-message-user-link'
        key={part}
        user={user}
        className='underline'
      >
        @{user.username}
      </UserLink>
    ) : (
      fallback
    )
  })
}

/** Says who invited whom, with links to the people named. */
export function describeInvitation(t: Translator, invitation: HouseholdInvitation, sent: boolean) {
  return sent
    ? renderInvitationMessage(
        t('settings.householdInvitations.sentFor', { invitee: INVITEE_SLOT }),
        { [INVITEE_SLOT]: invitation.invited_user },
        t('settings.householdInvitations.memberFallback'),
      )
    : invitation.invited_by.id === invitation.household_owner.id
      ? renderInvitationMessage(
          t('settings.householdInvitations.receivedFromOwner', { owner: OWNER_SLOT }),
          { [OWNER_SLOT]: invitation.household_owner },
          t('settings.householdInvitations.memberFallback'),
        )
      : renderInvitationMessage(
          t('settings.householdInvitations.receivedFromOther', {
            inviter: INVITER_SLOT,
            owner: OWNER_SLOT,
          }),
          {
            [INVITER_SLOT]: invitation.invited_by,
            [OWNER_SLOT]: invitation.household_owner,
          },
          t('settings.householdInvitations.memberFallback'),
        )
}
