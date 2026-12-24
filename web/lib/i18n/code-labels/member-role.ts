import type { MessageKey } from '@ts-shared/ui-messages'
import type { CommunityMember } from '@/types/api-responses'
import type { DirectMessageParticipant } from '@/types/messages'

export const MEMBER_ROLE_LABEL_KEYS: Record<
  CommunityMember['role'] | DirectMessageParticipant['role'],
  MessageKey
> = {
  owner: 'extracted.communities.communityModeratorsAside.owner_4b1b8aa3',
  admin: 'extracted.users.userProfileHeader.admin_c1c224b0',
  moderator: 'extracted.communities.communityModeratorStatsPanel.moderator_6748ec8b',
  member: 'extracted.messages.participantsPanel.member_7c968fb7',
}
