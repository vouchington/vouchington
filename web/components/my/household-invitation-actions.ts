import type { Translator } from '@ts-shared/ui-messages'
import {
  acceptHouseholdInvitation,
  createHouseholdInvitation,
  declineHouseholdInvitation,
  revokeHouseholdInvitation,
} from '@/lib/api/client/household-invitations'
import type { HouseholdInvitation } from '@/types/household-invitations'
import onError from '@/lib/on-error'

export async function resolveInvitation(
  invitation: HouseholdInvitation,
  action: 'accept' | 'decline' | 'revoke',
) {
  if (action === 'accept') return acceptHouseholdInvitation(invitation.id)
  if (action === 'decline') return declineHouseholdInvitation(invitation.id)
  return revokeHouseholdInvitation(invitation.household_id, invitation.id)
}

export async function sendInvitation(
  householdId: string,
  user: string,
  relationship: string,
  t: Translator,
) {
  const requested = relationship.trim() ? relationship : null
  const { invitation } = await createHouseholdInvitation(householdId, {
    user,
    ...(requested ? { relationship: requested } : {}),
  })
  // A retry returns the original pending invitation. Only an exact match confirms this draft.
  const matches = invitation.relationship === requested
  if (!matches) {
    onError(new Error('Pending invitation has a different relationship'), {
      fallback: t('settings.householdInvitations.differentRelationship'),
      skipSentry: true,
    })
  }
  return { invitation, matches }
}

export function reportInvitationError(err: unknown, t: Translator) {
  onError(err, {
    fallback: t('settings.householdInvitations.invitationSendFailed'),
    displayMessageByCode: {
      HOUSEHOLD_INVITATION_SELF: t('settings.householdInvitations.inviteSelf'),
      HOUSEHOLD_INVITEE_ALREADY_MEMBER: t('settings.householdInvitations.alreadyMember'),
    },
  })
}
