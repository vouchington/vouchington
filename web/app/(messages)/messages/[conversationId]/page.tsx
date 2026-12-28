import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { loadConversationRoster } from '@/lib/api/conversation-roster'
import { cache, Suspense } from 'react'
import { getGroupConversationLabel } from '@/components/messages/group-conversation-label'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import {
  getConversation,
  getConversationParticipants,
  getMyMessageThread,
} from '@/lib/api/server/messages'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { DirectMessagePageClient } from './conversation-page-client'

export const dynamic = 'force-dynamic'

const getRoster = cache((conversationId: string) =>
  loadConversationRoster(after =>
    getConversationParticipants(conversationId, { after, limit: 50 }),
  ),
)

interface Props {
  params: Promise<{ conversationId: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  try {
    const { conversationId } = await params
    const currentUser = await getCurrentUser()
    if (!currentUser) return createNoIndexMetadata()

    const threadResponse = await getMyMessageThread(conversationId)
    if (!threadResponse) return createNoIndexMetadata()

    const [participants, t] = await Promise.all([getRoster(conversationId), getTranslations()])
    const others = participants.filter(p => p.user_id !== currentUser.id)
    const label = getGroupConversationLabel(others, t)

    return createNoIndexMetadata(`${label} | ${t('extracted.messages.page.messages_04d7b483')}`)
  } catch {
    return createNoIndexMetadata()
  }
}

export default async function DirectMessagePage({ params }: Props) {
  const { conversationId } = await params
  const currentUser = await getCurrentUser()
  if (!currentUser) notFound()

  const [threadResponse, participants, conversation] = await Promise.all([
    getMyMessageThread(conversationId),
    getRoster(conversationId),
    getConversation(conversationId),
  ])

  if (!threadResponse) notFound()

  const isOwner = participants.find(p => p.user_id === currentUser.id)?.role === 'owner'

  return (
    <Suspense fallback={null}>
      <DirectMessagePageClient
        key={conversationId}
        conversationId={conversationId}
        currentUserId={currentUser.id}
        initialMessages={threadResponse.results}
        initialHasMore={threadResponse.page_info.has_next_page}
        initialEndCursor={threadResponse.page_info.end_cursor}
        initialParticipants={participants}
        isOwner={isOwner}
        initialParticipantAddPolicy={conversation?.participant_add_policy ?? 'owner_only'}
      />
    </Suspense>
  )
}
