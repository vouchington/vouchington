import type { Translator } from '@ts-shared/ui-messages'
import { createHouseholdInvitation } from '@/lib/api/client/household-invitations'
import onError from '@/lib/on-error'

export async function sendInvitation(
  householdId: string,
  user: string,
  relationship: string,
  t: Translator,
) {
  const requested = relationship.trim() ? relationship : null
  try {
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
  } catch (err) {
    onError(err, {
      fallback: t('settings.householdInvitations.invitationSendFailed'),
      displayMessageByCode: {
        HOUSEHOLD_INVITATION_SELF: t('settings.householdInvitations.inviteSelf'),
        HOUSEHOLD_INVITEE_ALREADY_MEMBER: t('settings.householdInvitations.alreadyMember'),
      },
    })
    return null
  }
}
