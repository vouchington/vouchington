import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import type { DirectMessageParticipant } from '@/types/messages'
import { getGroupConversationLabel } from '../group-conversation-label'

const t = createTranslator('es', esMessages)

function people(...usernames: (string | null)[]) {
  return usernames.map(username => ({ username })) as DirectMessageParticipant[]
}

describe('getGroupConversationLabel in Spanish', () => {
  it('names a conversation with nobody else in it', () => {
    expect(getGroupConversationLabel([], t)).toBe('Conversación')
  })

  it('lists up to three people and calls one without a username a member', () => {
    expect(getGroupConversationLabel(people('ana', null, 'leo'), t)).toBe('@ana, Miembro, @leo')
  })

  it('counts the people it does not name', () => {
    expect(getGroupConversationLabel(people('ana', 'luz', 'leo', 'sol', 'eva'), t)).toBe(
      '@ana, @luz, @leo y 2 más',
    )
  })
})
