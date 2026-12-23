import type { Translator } from '@ts-shared/ui-messages'
import type { DirectMessageParticipant } from '@/types/messages'

const DISPLAYED_NAMES = 3

export function getGroupConversationLabel(
  others: DirectMessageParticipant[],
  t: Translator,
): string {
  if (others.length === 0) return t('extracted.messages.groupThreadHeader.conversation')
  const names = others
    .slice(0, DISPLAYED_NAMES)
    .map(p =>
      p.username ? `@${p.username}` : t('extracted.messages.participantsPanel.member_7c968fb7'),
    )
    .join(', ')
  const count = others.length - DISPLAYED_NAMES
  return count > 0
    ? t('extracted.messages.groupConversationLabel.namesAndMore_d335281d', { names, count })
    : names
}
