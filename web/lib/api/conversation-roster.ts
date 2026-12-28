import type { DirectMessageParticipant } from '@/types/messages'

export interface ParticipantPage {
  results: DirectMessageParticipant[]
  page_info: { has_next_page: boolean; end_cursor: string | null }
}

// There can be at most 50 participants, even if the runtime limit reduces each page to one.
export async function loadConversationRoster(
  fetchPage: (after?: string) => Promise<ParticipantPage | null>,
): Promise<DirectMessageParticipant[]> {
  const participants: DirectMessageParticipant[] = []
  let after: string | undefined
  for (let page = 0; page < 50; page++) {
    // oxlint-disable-next-line no-await-in-loop -- each cursor comes from the preceding page.
    const response = await fetchPage(after)
    if (!response) return []
    participants.push(...response.results)
    if (!response.page_info.has_next_page) return participants
    const next = response.page_info.end_cursor
    if (!next || next === after) break
    after = next
  }
  throw new Error('Incomplete group conversation roster')
}
