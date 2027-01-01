'use client'

import { useOptionalMessagesSidebar } from '@/lib/messages-sidebar-context'
import { useState } from 'react'
import { PageWithAside } from '@/components/page-with-aside'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { GroupThreadHeader } from '@/components/messages/group-thread-header'
import { getGroupConversationLabel } from '@/components/messages/group-conversation-label'
import { ParticipantsPanel } from '@/components/messages/participants-panel'
import { getDirectMessageThreadClient } from '@/lib/api/client/messages'
import { ThreadRefreshError } from '@/components/messages/thread-refresh-error'
import { useThreadMessages } from '@/components/messages/use-thread-messages'
import type { DirectMessage, DirectMessageParticipant } from '@/types/messages'
import { useResolvedBreadcrumbs } from '@/lib/navigation/use-resolved-breadcrumbs'
import { useTranslations } from '@/lib/i18n/use-translations'
import { DirectMessageComposeForm } from './direct-message-compose-form'
import { DirectMessageList } from './direct-message-list'

interface Props {
  conversationId: string
  currentUserId: string
  initialMessages: DirectMessage[]
  initialHasMore: boolean
  initialEndCursor: string | null
  initialParticipants: DirectMessageParticipant[]
  isOwner: boolean
  initialParticipantAddPolicy: 'owner_only' | 'all_members'
}

export function DirectMessagePageClient({
  conversationId,
  currentUserId,
  initialMessages,
  initialHasMore,
  initialEndCursor,
  initialParticipants,
  isOwner,
  initialParticipantAddPolicy,
}: Props) {
  const t = useTranslations()
  const [liveParticipants, setLiveParticipants] =
    useState<DirectMessageParticipant[]>(initialParticipants)
  const sidebar = useOptionalMessagesSidebar()
  const [sending, setSending] = useState(false)
  const [leaving, setLeaving] = useState(false)
  function updateParticipants(roster: DirectMessageParticipant[]) {
    setLiveParticipants(roster)
    sidebar?.updateParticipants(
      conversationId,
      roster.flatMap(p =>
        p.user_id && p.user_id !== currentUserId && p.username ? [p.username] : [],
      ),
    )
  }
  const others = liveParticipants.filter(participant => participant.user_id !== currentUserId)
  const conversationName = getGroupConversationLabel(others, t)

  const breadcrumbItems = useResolvedBreadcrumbs({
    tail: [
      { name: t('extracted.components.navbar.messages_04d7b483'), path: '/messages' },
      { name: conversationName, path: `#` },
    ],
  })
  const {
    messages,
    setMessages,
    hasMore,
    loadingMore,
    loadMoreError,
    setLoadMoreError,
    handleLoadMore,
    refreshLatest,
    refreshError,
    refreshing,
  } = useThreadMessages({
    initialMessages,
    initialHasMore,
    initialEndCursor,
    scope: conversationId,
    fetchPage: options => getDirectMessageThreadClient(conversationId, options),
    loadError: t(
      'extracted.conversationid.conversationPageClient.failedToLoadOlderMessages_a326f2e3',
    ),
  })

  const aside = (
    <ParticipantsPanel
      conversationId={conversationId}
      currentUserId={currentUserId}
      isOwner={isOwner}
      sending={sending}
      onLeavingChange={setLeaving}
      initialParticipants={liveParticipants}
      initialParticipantAddPolicy={initialParticipantAddPolicy}
      onParticipantsChange={updateParticipants}
    />
  )

  return (
    <PageWithAside
      showFooter={false}
      aside={aside}
    >
      <div className='flex h-full flex-col gap-4'>
        <Breadcrumbs items={breadcrumbItems} />

        <GroupThreadHeader
          participants={liveParticipants}
          currentUserId={currentUserId}
        />

        <DirectMessageList
          messages={messages}
          currentUserId={currentUserId}
          hasMore={hasMore}
          loadingMore={loadingMore}
          loadMoreError={loadMoreError}
          onLoadMore={() => {
            void handleLoadMore()
          }}
          onClearError={() => setLoadMoreError(null)}
        />
        <ThreadRefreshError
          message={refreshError}
          refreshing={refreshing}
          retry={refreshLatest}
        />
        <DirectMessageComposeForm
          onSendingChange={setSending}
          leaving={leaving}
          onSent={refreshLatest}
          conversationId={conversationId}
          currentUserId={currentUserId}
          setMessages={setMessages}
          recipientIds={others.flatMap(p => (p.user_id ? [p.user_id] : []))}
          onParticipantsChange={updateParticipants}
        />
      </div>
    </PageWithAside>
  )
}
